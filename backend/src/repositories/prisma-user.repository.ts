import { Prisma } from '@prisma/client';
import { ConflictError } from '../errors/app-error';
import { getPrismaClient } from '../lib/prisma';
import type { CreateUserInput, UserRecord, UserRepository } from './user.repository';

/**
 * PostgreSQL-backed UserRepository implemented with Prisma ORM.
 */
export class PrismaUserRepository implements UserRepository {
  async findByEmail(email: string): Promise<UserRecord | null> {
    const prisma = getPrismaClient();
    return prisma.user.findUnique({ where: { email } });
  }

  async findById(id: string): Promise<UserRecord | null> {
    const prisma = getPrismaClient();
    return prisma.user.findUnique({ where: { id } });
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    const prisma = getPrismaClient();
    try {
      return await prisma.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash: input.passwordHash,
          role: input.role,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictError('An account with this email already exists');
      }
      throw error;
    }
  }
}
