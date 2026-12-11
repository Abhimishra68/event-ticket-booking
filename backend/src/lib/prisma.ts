import { PrismaClient } from '@prisma/client';

let prismaInstance: PrismaClient | undefined;

/**
 * Returns a lazily instantiated PrismaClient singleton.
 */
export function getPrismaClient(): PrismaClient {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient();
  }
  return prismaInstance;
}
