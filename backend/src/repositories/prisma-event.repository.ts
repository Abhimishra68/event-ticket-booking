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
    const conditions: Prisma.EventWhereInput[] = [{ deletedAt: null }, { startsAt: { gt: now } }];

    if (filter.name) {
      conditions.push({ name: { contains: filter.name, mode: 'insensitive' } });
    }
    if (filter.venue) {
      conditions.push({ venue: { contains: filter.venue, mode: 'insensitive' } });
    }
    if (filter.category) {
      conditions.push({ category: filter.category });
    }
    if (filter.from) {
      conditions.push({ startsAt: { gte: filter.from } });
    }
    if (filter.to) {
      conditions.push({ startsAt: { lte: filter.to } });
    }
    if (filter.minPricePaise !== undefined) {
      conditions.push({ ticketPricePaise: { gte: filter.minPricePaise } });
    }
    if (filter.maxPricePaise !== undefined) {
      conditions.push({ ticketPricePaise: { lte: filter.maxPricePaise } });
    }

    return prisma.event.findMany({
      where: { AND: conditions },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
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
