import { Prisma } from '@prisma/client';
import { ConflictError } from '../errors/app-error';
import { getPrismaClient } from '../lib/prisma';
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

  async findUpcoming(_now: Date, _options?: { includePast?: boolean }): Promise<EventRecord[]> {
    void _now;
    void _options;
    throw new Error('Not implemented');
  }

  async searchUpcoming(_now: Date, _filter: EventSearchFilter): Promise<EventRecord[]> {
    void _now;
    void _filter;
    throw new Error('Not implemented');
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
