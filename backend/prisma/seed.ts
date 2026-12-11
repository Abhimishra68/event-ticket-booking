import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS ?? 12);

  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@eventbooking.dev')
    .trim()
    .toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'AdminPass123!';
  const adminPasswordHash = await bcrypt.hash(adminPassword, saltRounds);

  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      name: 'System Admin',
      role: 'ADMIN',
      passwordHash: adminPasswordHash,
    },
    create: {
      name: 'System Admin',
      email: adminEmail,
      passwordHash: adminPasswordHash,
      role: 'ADMIN',
    },
  });

  const demoUserEmail = (process.env.SEED_USER_EMAIL ?? 'user@eventbooking.dev')
    .trim()
    .toLowerCase();
  const demoUserPassword = process.env.SEED_USER_PASSWORD ?? 'UserPass123!';
  const demoUserPasswordHash = await bcrypt.hash(demoUserPassword, saltRounds);

  await prisma.user.upsert({
    where: { email: demoUserEmail },
    update: {
      name: 'Demo User',
      role: 'USER',
      passwordHash: demoUserPasswordHash,
    },
    create: {
      name: 'Demo User',
      email: demoUserEmail,
      passwordHash: demoUserPasswordHash,
      role: 'USER',
    },
  });

  console.log(`Seeded admin (${adminEmail}) and demo user (${demoUserEmail})`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
