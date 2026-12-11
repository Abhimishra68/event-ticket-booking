import 'dotenv/config';
import { PrismaClient, type EventCategory } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDaysFromNow(daysOffset: number, hourUtc = 14, minuteUtc = 0): Date {
  const target = new Date(Date.now() + daysOffset * DAY_MS);
  target.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return target;
}

interface SeedEventSpec {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  daysOffset: number;
  hourUtc: number;
  ticketPricePaise: number;
  seatsAvailable: number;
}

const SEED_EVENTS: SeedEventSpec[] = [
  // 12 Upcoming Events across all 4 mandatory categories
  {
    code: 'DEMO-CON-01',
    name: 'Arijit Singh Live in Concert',
    venue: 'Jio World Garden, Mumbai',
    category: 'CONCERT',
    daysOffset: 4,
    hourUtc: 14,
    ticketPricePaise: 299900,
    seatsAvailable: 180,
  },
  {
    code: 'DEMO-CNF-01',
    name: 'React India Craftsmanship Conf',
    venue: 'ITC Grand Chola, Chennai',
    category: 'CONFERENCE',
    daysOffset: 6,
    hourUtc: 4,
    ticketPricePaise: 349900,
    seatsAvailable: 150,
  },
  {
    code: 'DEMO-THT-01',
    name: 'The Mousetrap Stage Revival',
    venue: 'Prithvi Theatre, Mumbai',
    category: 'THEATRE',
    daysOffset: 8,
    hourUtc: 13,
    ticketPricePaise: 65000,
    seatsAvailable: 60,
  },
  {
    code: 'DEMO-SPT-01',
    name: 'Pro Kabaddi League Final',
    venue: 'NSCI Dome, Mumbai',
    category: 'SPORTS',
    daysOffset: 9,
    hourUtc: 14,
    ticketPricePaise: 125000,
    seatsAvailable: 320,
  },
  {
    code: 'DEMO-CON-02',
    name: 'Prateek Kuhad Acoustic Tour',
    venue: 'Manpho Convention Centre, Bengaluru',
    category: 'CONCERT',
    daysOffset: 11,
    hourUtc: 14,
    ticketPricePaise: 149900,
    seatsAvailable: 95,
  },
  {
    code: 'DEMO-CNF-02',
    name: 'Node.js & Distributed Systems Summit',
    venue: 'HICC Convention Centre, Hyderabad',
    category: 'CONFERENCE',
    daysOffset: 15,
    hourUtc: 4,
    ticketPricePaise: 249900,
    seatsAvailable: 120,
  },
  {
    code: 'DEMO-SPT-02',
    name: 'Indian Super League Derby',
    venue: 'Salt Lake Stadium, Kolkata',
    category: 'SPORTS',
    daysOffset: 18,
    hourUtc: 13,
    ticketPricePaise: 79900,
    seatsAvailable: 500,
  },
  {
    code: 'DEMO-THT-02',
    name: 'Mughal-e-Azam Musical',
    venue: 'Kamani Auditorium, New Delhi',
    category: 'THEATRE',
    daysOffset: 19,
    hourUtc: 13,
    ticketPricePaise: 220000,
    seatsAvailable: 110,
  },
  {
    code: 'DEMO-CON-03',
    name: 'Coke Studio Indie Night',
    venue: 'Jawaharlal Nehru Stadium, New Delhi',
    category: 'CONCERT',
    daysOffset: 22,
    hourUtc: 14,
    ticketPricePaise: 199900,
    seatsAvailable: 240,
  },
  {
    code: 'DEMO-CNF-03',
    name: 'Cloud Native & PostgresConf',
    venue: 'NIMHANS Convention Centre, Bengaluru',
    category: 'CONFERENCE',
    daysOffset: 28,
    hourUtc: 4,
    ticketPricePaise: 179900,
    seatsAvailable: 85,
  },
  {
    code: 'DEMO-SPT-03',
    name: 'Premier Badminton Masters',
    venue: 'Gachibowli Indoor Stadium, Hyderabad',
    category: 'SPORTS',
    daysOffset: 32,
    hourUtc: 12,
    ticketPricePaise: 99900,
    seatsAvailable: 210,
  },
  {
    code: 'DEMO-THT-03',
    name: 'Tughlaq Classic Play',
    venue: 'Ranga Shankara, Bengaluru',
    category: 'THEATRE',
    daysOffset: 36,
    hourUtc: 13,
    ticketPricePaise: 49900,
    seatsAvailable: 75,
  },
  // Upcoming Sold-Out Event (0 seats available — disabled Book button in UI)
  {
    code: 'DEMO-SOLDOUT-01',
    name: 'AR Rahman Symphony Experience',
    venue: 'DY Patil Stadium, Navi Mumbai',
    category: 'CONCERT',
    daysOffset: 14,
    hourUtc: 14,
    ticketPricePaise: 399900,
    seatsAvailable: 0,
  },
  // Past Event (excluded from user listing, visible to Admins with includePast=true)
  {
    code: 'DEMO-PAST-01',
    name: 'Software Craftsmanship Open Space',
    venue: 'Baner Tech Park, Pune',
    category: 'CONFERENCE',
    daysOffset: -14,
    hourUtc: 5,
    ticketPricePaise: 49900,
    seatsAvailable: 45,
  },
];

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

  for (const spec of SEED_EVENTS) {
    const startsAt = utcDaysFromNow(spec.daysOffset, spec.hourUtc);
    await prisma.event.upsert({
      where: { code: spec.code },
      update: {
        name: spec.name,
        venue: spec.venue,
        category: spec.category,
        startsAt,
        ticketPricePaise: spec.ticketPricePaise,
        seatsAvailable: spec.seatsAvailable,
        deletedAt: null,
      },
      create: {
        code: spec.code,
        name: spec.name,
        venue: spec.venue,
        category: spec.category,
        startsAt,
        ticketPricePaise: spec.ticketPricePaise,
        seatsAvailable: spec.seatsAvailable,
      },
    });
  }

  console.log(
    `Seeded admin (${adminEmail}), demo user (${demoUserEmail}), and ${SEED_EVENTS.length} demo events (12 upcoming available, 1 sold-out, 1 past).`,
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
