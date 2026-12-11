import { ConflictError, NotFoundError, ValidationError } from '../errors/app-error';
import { getPrismaClient } from '../lib/prisma';
import { MAX_PG_INT } from '../validators/zod-utils';
import type {
  BookingRecord,
  BookingRepository,
  BookingWithEventRecord,
  BookTicketsInput,
} from './booking.repository';

/**
 * PostgreSQL-backed BookingRepository using atomic conditional updates inside transactions.
 */
export class PrismaBookingRepository implements BookingRepository {
  async bookTicketsAtomically(input: BookTicketsInput): Promise<BookingRecord> {
    const prisma = getPrismaClient();

    return prisma.$transaction(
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

        return tx.booking.create({
          data: {
            userId: input.userId,
            eventId: input.eventId,
            tickets: input.tickets,
            unitPricePaise,
            totalPricePaise,
            bookedAt: input.now,
            status: 'CONFIRMED',
          },
        });
      },
      { maxWait: 15000, timeout: 15000 },
    );
  }

  async findById(id: string): Promise<BookingRecord | null> {
    const prisma = getPrismaClient();
    return prisma.booking.findUnique({ where: { id } });
  }

  async findByUserId(userId: string): Promise<BookingWithEventRecord[]> {
    const prisma = getPrismaClient();
    return prisma.booking.findMany({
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
  }
}
