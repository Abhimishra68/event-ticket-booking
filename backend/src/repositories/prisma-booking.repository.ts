import { Prisma, type Booking as PrismaBookingModel } from '@prisma/client';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors/app-error';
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

interface CancelledBookingRow {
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
      return await withDeadlockRetry(() =>
        prisma.$transaction(
          async (tx) => {
            const updatedRows = await tx.$queryRaw<Array<{ ticket_price_paise: number }>>`
              UPDATE events
              SET seats_available = seats_available - ${input.tickets},
                  updated_at = ${input.now}
              WHERE id = ${input.eventId}::uuid
                AND deleted_at IS NULL
                AND starts_at > ${input.now}
                AND seats_available >= ${input.tickets}
              RETURNING ticket_price_paise
            `;

            const updatedRow = updatedRows[0];
            if (!updatedRow) {
              const event = await tx.event.findUnique({ where: { id: input.eventId } });
              if (!event || event.deletedAt !== null) {
                throw new NotFoundError('Event not found');
              }
              if (event.startsAt.getTime() <= input.now.getTime()) {
                throw new ConflictError('Cannot book tickets for an event that has already started');
              }
              throw new ConflictError('Not enough seats available for this event');
            }

            const unitPricePaise = updatedRow.ticket_price_paise;
            const totalPricePaise = unitPricePaise * input.tickets;

            if (!Number.isSafeInteger(totalPricePaise) || totalPricePaise > MAX_PG_INT) {
              throw new ValidationError('Total booking price exceeds maximum supported amount');
            }

            const created = await tx.booking.create({
              data: {
                userId: input.userId,
                eventId: input.eventId,
                tickets: input.tickets,
                unitPricePaise,
                totalPricePaise,
                bookedAt: input.now,
                status: 'CONFIRMED',
                ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
              },
            });

            return toBookingRecord(created);
          },
          { maxWait: 15000, timeout: 15000 },
        ),
      );
    } catch (error) {
      if (
        input.idempotencyKey &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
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

    return withDeadlockRetry(() =>
      prisma.$transaction(
        async (tx) => {
          const updatedRows = await tx.$queryRaw<CancelledBookingRow[]>`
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

          await tx.event.update({
            where: { id: updatedRow.event_id },
            data: { seatsAvailable: { increment: updatedRow.tickets } },
          });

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
