import { Prisma } from '@prisma/client';
import { ConflictError, ValidationError } from '../errors/app-error';
import { getPrismaClient } from '../lib/prisma';
import { MAX_PG_INT } from '../validators/zod-utils';
import type {
  CreateEventRecordInput,
  EventRecord,
  EventRepository,
  EventSearchFilter,
  SoftDeleteEventResult,
  UpdateEventRecordInput,
} from './event.repository';

/**
 * PostgreSQL-backed EventRepository implemented with Prisma ORM.
 */
export class PrismaEventRepository implements EventRepository {
  async findById(id: string): Promise<EventRecord | null> {
    const prisma = getPrismaClient();
    return prisma.event.findUnique({ where: { id } });
  }

  async findByCode(code: string): Promise<EventRecord | null> {
    const prisma = getPrismaClient();
    return prisma.event.findUnique({ where: { code } });
  }

  async findUpcoming(now: Date, options: { includePast?: boolean } = {}): Promise<EventRecord[]> {
    const prisma = getPrismaClient();
    return prisma.event.findMany({
      where: {
        deletedAt: null,
        ...(options.includePast ? {} : { startsAt: { gt: now } }),
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
  }

  async searchUpcoming(now: Date, filter: EventSearchFilter): Promise<EventRecord[]> {
    const prisma = getPrismaClient();
    const conditions: Prisma.Sql[] = [
      Prisma.sql`deleted_at IS NULL`,
      Prisma.sql`starts_at > ${now}`,
    ];

    if (filter.name) {
      conditions.push(Prisma.sql`strpos(LOWER(name), LOWER(${filter.name})) > 0`);
    }
    if (filter.venue) {
      conditions.push(Prisma.sql`strpos(LOWER(venue), LOWER(${filter.venue})) > 0`);
    }
    if (filter.category) {
      conditions.push(Prisma.sql`category = ${filter.category}::"EventCategory"`);
    }
    if (filter.from) {
      conditions.push(Prisma.sql`starts_at >= ${filter.from}`);
    }
    if (filter.to) {
      conditions.push(Prisma.sql`starts_at <= ${filter.to}`);
    }
    if (filter.minPricePaise !== undefined) {
      conditions.push(Prisma.sql`ticket_price_paise >= ${filter.minPricePaise}`);
    }
    if (filter.maxPricePaise !== undefined) {
      conditions.push(Prisma.sql`ticket_price_paise <= ${filter.maxPricePaise}`);
    }

    return prisma.$queryRaw<EventRecord[]>`
      SELECT
        id::text AS id,
        code,
        name,
        venue,
        category::text AS category,
        starts_at AS "startsAt",
        ticket_price_paise AS "ticketPricePaise",
        seats_available AS "seatsAvailable",
        deleted_at AS "deletedAt",
        created_at AS "createdAt",
        updated_at AS "updatedAt"
      FROM events
      WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY starts_at ASC, id ASC
    `;
  }

  async create(input: CreateEventRecordInput): Promise<EventRecord> {
    const prisma = getPrismaClient();
    try {
      return await prisma.event.create({
        data: {
          code: input.code,
          name: input.name,
          venue: input.venue,
          category: input.category,
          startsAt: input.startsAt,
          ticketPricePaise: input.ticketPricePaise,
          seatsAvailable: input.seatsAvailable,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictError(`Event with code "${input.code}" already exists`);
      }
      throw error;
    }
  }

  async update(id: string, input: UpdateEventRecordInput): Promise<EventRecord | null> {
    const prisma = getPrismaClient();
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.event.findFirst({
          where: { id, deletedAt: null },
        });
        if (!existing) {
          return null;
        }

        return tx.event.update({
          where: { id },
          data: {
            code: input.code,
            name: input.name,
            venue: input.venue,
            category: input.category,
            startsAt: input.startsAt,
            ticketPricePaise: input.ticketPricePaise,
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new ConflictError(`Event with code "${input.code}" already exists`);
        }
        if (error.code === 'P2025') {
          return null;
        }
      }
      throw error;
    }
  }

  async addSeats(id: string, seats: number): Promise<EventRecord | null> {
    const prisma = getPrismaClient();
    return prisma.$transaction(
      async (tx) => {
        const maxSeatsBeforeAdd = MAX_PG_INT - seats;
        const updated = await tx.event.updateMany({
          where: {
            id,
            deletedAt: null,
            seatsAvailable: { lte: maxSeatsBeforeAdd },
          },
          data: {
            seatsAvailable: { increment: seats },
          },
        });

        if (updated.count === 0) {
          const existing = await tx.event.findUnique({ where: { id } });
          if (!existing || existing.deletedAt !== null) {
            return null;
          }
          throw new ValidationError('Total seats available exceeds maximum supported integer');
        }

        return tx.event.findUniqueOrThrow({ where: { id } });
      },
      { maxWait: 15000, timeout: 15000 },
    );
  }

  async softDeleteWithBookings(id: string, deletedAt: Date): Promise<SoftDeleteEventResult | null> {
    const prisma = getPrismaClient();
    return prisma.$transaction(async (tx) => {
      const updatedEvent = await tx.event.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt },
      });

      if (updatedEvent.count === 0) {
        return null;
      }

      const cancelledBookings = await tx.booking.updateMany({
        where: { eventId: id, status: 'CONFIRMED' },
        data: {
          status: 'CANCELLED',
          cancelledAt: deletedAt,
        },
      });

      return {
        eventId: id,
        deletedAt,
        cancelledBookingsCount: cancelledBookings.count,
      };
    });
  }
}
