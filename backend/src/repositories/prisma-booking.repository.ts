import { randomUUID } from 'node:crypto';
import { Prisma, type Booking as PrismaBookingModel } from '@prisma/client';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../errors/app-error';
import { getPrismaClient } from '../lib/prisma';
import { withDeadlockRetry } from '../lib/tx-retry';
import { MAX_PG_INT } from '../validators/zod-utils';
import type {
  BookingRecord,
  BookingRepository,
  BookingStatus,
  BookingWithEventRecord,
  BookTicketsInput,
  CancelBookingInput,
} from './booking.repository';

interface BookingQueryRow {
  id: string;
  user_id: string;
  event_id: string;
  tickets: number;
  unit_price_paise: number;
  total_price_paise: number;
  status: string;
  booked_at: Date;
  cancelled_at: Date | null;
}

function getPgSqlState(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const err = error as { code?: unknown; meta?: { code?: unknown } };
  if (typeof err.meta?.code === 'string') {
    return err.meta.code;
  }
  return typeof err.code === 'string' ? err.code : undefined;
}

function toBookingRecordFromRaw(row: BookingQueryRow): BookingRecord {
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: row.tickets,
    unitPricePaise: row.unit_price_paise,
    totalPricePaise: row.total_price_paise,
    status: row.status as BookingStatus,
    bookedAt: row.booked_at,
    cancelledAt: row.cancelled_at,
  };
}

function toBookingRecord(row: PrismaBookingModel): BookingRecord {
  return {
    id: row.id,
    userId: row.userId,
    eventId: row.eventId,
    tickets: row.tickets,
    unitPricePaise: row.unitPricePaise,
    totalPricePaise: row.totalPricePaise,
    status: row.status,
    bookedAt: row.bookedAt,
    cancelledAt: row.cancelledAt,
  };
}

function assertIdempotentMatch(row: PrismaBookingModel, input: BookTicketsInput): BookingRecord {
  if (row.eventId !== input.eventId || row.tickets !== input.tickets) {
    throw new ConflictError('Idempotency-Key cannot be reused with different booking details');
  }
  return toBookingRecord(row);
}

/**
 * PostgreSQL-backed BookingRepository using atomic conditional updates inside transactions.
 */
export class PrismaBookingRepository implements BookingRepository {
  async bookTicketsAtomically(input: BookTicketsInput): Promise<BookingRecord> {
    const prisma = getPrismaClient();

    if (input.idempotencyKey) {
      const existing = await prisma.booking.findUnique({
        where: {
          userId_idempotencyKey: {
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (existing) {
        return assertIdempotentMatch(existing, input);
      }
    }

    try {
      // Single-statement PostgreSQL data-modifying CTE executes UPDATE events + INSERT bookings
      // inside one atomic SQL transaction without holding row locks across extra network roundtrips.
      const insertedRows = await withDeadlockRetry(
        () =>
          prisma.$queryRaw<BookingQueryRow[]>`
          WITH updated AS (
            UPDATE events
            SET seats_available = seats_available - ${input.tickets},
                updated_at = ${input.now}
            WHERE id = ${input.eventId}::uuid
              AND deleted_at IS NULL
              AND starts_at > ${input.now}
              AND seats_available >= ${input.tickets}
            RETURNING id, ticket_price_paise
          )
          INSERT INTO bookings (
            id,
            user_id,
            event_id,
            tickets,
            unit_price_paise,
            total_price_paise,
            status,
            idempotency_key,
            booked_at
          )
          SELECT
            ${randomUUID()}::uuid,
            ${input.userId}::uuid,
            u.id,
            ${input.tickets},
            u.ticket_price_paise,
            (u.ticket_price_paise::bigint * ${input.tickets}::bigint)::integer,
            'CONFIRMED'::"BookingStatus",
            ${input.idempotencyKey ?? null}::varchar(128),
            ${input.now}
          FROM updated u
          RETURNING
            id::text AS id,
            user_id::text AS user_id,
            event_id::text AS event_id,
            tickets,
            unit_price_paise,
            total_price_paise,
            status::text AS status,
            booked_at,
            cancelled_at
        `,
      );

      const createdRow = insertedRows[0];
      if (!createdRow) {
        const event = await prisma.event.findUnique({ where: { id: input.eventId } });
        if (!event || event.deletedAt !== null) {
          throw new NotFoundError('Event not found');
        }
        if (event.startsAt.getTime() <= input.now.getTime()) {
          throw new ConflictError('Cannot book tickets for an event that has already started');
        }
        throw new ConflictError('Not enough seats available for this event');
      }

      return toBookingRecordFromRaw(createdRow);
    } catch (error) {
      const sqlState = getPgSqlState(error);

      if (sqlState === '22003') {
        throw new ValidationError('Total booking price exceeds maximum supported amount');
      }

      if (sqlState === '23503') {
        const userExists = await prisma.user.findUnique({
          where: { id: input.userId },
          select: { id: true },
        });
        if (!userExists) {
          throw new UnauthorizedError('Authenticated user no longer exists');
        }
      }

      if (
        input.idempotencyKey &&
        ((error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') ||
          sqlState === '23505')
      ) {
        const existing = await prisma.booking.findUnique({
          where: {
            userId_idempotencyKey: {
              userId: input.userId,
              idempotencyKey: input.idempotencyKey,
            },
          },
        });
        if (existing) {
          return assertIdempotentMatch(existing, input);
        }
      }
      throw error;
    }
  }

  async cancelBookingAtomically(input: CancelBookingInput): Promise<BookingRecord> {
    const prisma = getPrismaClient();

    try {
      return await withDeadlockRetry(() =>
        prisma.$transaction(
          async (tx) => {
            const updatedRows = await tx.$queryRaw<BookingQueryRow[]>`
              UPDATE bookings AS b
              SET status = 'CANCELLED'::"BookingStatus",
                  cancelled_at = ${input.now}
              FROM events AS e
              WHERE b.id = ${input.bookingId}::uuid
                AND b.user_id = ${input.userId}::uuid
                AND b.status = 'CONFIRMED'::"BookingStatus"
                AND e.id = b.event_id
                AND e.deleted_at IS NULL
                AND e.starts_at > ${input.now}
              RETURNING
                b.id,
                b.user_id,
                b.event_id,
                b.tickets,
                b.unit_price_paise,
                b.total_price_paise,
                b.status::text AS status,
                b.booked_at,
                b.cancelled_at
            `;

            const updatedRow = updatedRows[0];
            if (!updatedRow) {
              const existing = await tx.booking.findUnique({
                where: { id: input.bookingId },
                include: { event: true },
              });
              if (!existing) {
                throw new NotFoundError('Booking not found');
              }
              if (existing.userId !== input.userId) {
                throw new ForbiddenError('You can only cancel your own bookings');
              }
              if (existing.status !== 'CONFIRMED') {
                throw new ConflictError('Booking is already cancelled');
              }
              if (existing.event.deletedAt !== null) {
                throw new ConflictError('Cannot cancel booking for a deleted event');
              }
              if (existing.event.startsAt.getTime() <= input.now.getTime()) {
                throw new ConflictError('Cannot cancel booking after the event has started');
              }
              throw new ConflictError('Booking could not be cancelled');
            }

            const maxSeatsBeforeRestore = MAX_PG_INT - updatedRow.tickets;
            const restored = await tx.event.updateMany({
              where: {
                id: updatedRow.event_id,
                seatsAvailable: { lte: maxSeatsBeforeRestore },
              },
              data: { seatsAvailable: { increment: updatedRow.tickets } },
            });

            if (restored.count === 0) {
              throw new ValidationError('Updated seat count exceeds maximum supported integer');
            }

            return {
              id: updatedRow.id,
              userId: updatedRow.user_id,
              eventId: updatedRow.event_id,
              tickets: updatedRow.tickets,
              unitPricePaise: updatedRow.unit_price_paise,
              totalPricePaise: updatedRow.total_price_paise,
              status: updatedRow.status as BookingStatus,
              bookedAt: updatedRow.booked_at,
              cancelledAt: updatedRow.cancelled_at,
            };
          },
          { maxWait: 15000, timeout: 15000 },
        ),
      );
    } catch (error) {
      const sqlState = getPgSqlState(error);
      if (
        sqlState === '22003' ||
        (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2020')
      ) {
        throw new ValidationError('Updated seat count exceeds maximum supported integer');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<BookingRecord | null> {
    const prisma = getPrismaClient();
    const row = await prisma.booking.findUnique({ where: { id } });
    return row ? toBookingRecord(row) : null;
  }

  async findByUserId(userId: string): Promise<BookingWithEventRecord[]> {
    const prisma = getPrismaClient();
    const rows = await prisma.booking.findMany({
      where: { userId },
      include: {
        event: {
          select: {
            id: true,
            code: true,
            name: true,
            venue: true,
            category: true,
            startsAt: true,
            deletedAt: true,
          },
        },
      },
      orderBy: [{ bookedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({
      ...toBookingRecord(row),
      event: row.event,
    }));
  }
}
