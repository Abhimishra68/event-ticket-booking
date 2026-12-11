import 'dotenv/config';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app';
import { disconnectPrisma, getPrismaClient } from '../../src/lib/prisma';

const TEST_DOMAIN = '@dbtest.local';

jest.setTimeout(20000);

describe('Auth Real PostgreSQL Integration API', () => {
  const prisma = getPrismaClient();
  const app = createApp({
    bcryptSaltRounds: 4,
    enableRateLimit: false,
  });

  async function cleanupTestUsers() {
    await prisma.user.deleteMany({
      where: {
        email: { endsWith: TEST_DOMAIN },
      },
    });
  }

  beforeEach(async () => {
    await cleanupTestUsers();
  });

  afterAll(async () => {
    await cleanupTestUsers();
    await disconnectPrisma();
  });

  it('registers a user in PostgreSQL with bcrypt hash, USER role, and omits passwordHash', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: '  Real DB User  ',
        email: `  Real.User${TEST_DOMAIN.toUpperCase()} `,
        password: 'Password123',
        role: 'ADMIN',
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Real DB User',
      email: `real.user${TEST_DOMAIN}`,
      role: 'USER',
      createdAt: expect.any(String),
    });
    expect(res.body.passwordHash).toBeUndefined();

    const dbUser = await prisma.user.findUnique({
      where: { email: `real.user${TEST_DOMAIN}` },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.role).toBe('USER');
    expect(dbUser?.passwordHash).not.toBe('Password123');
  });

  it('rejects duplicate normalized email with 409 Conflict in PostgreSQL', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({
        name: 'First User',
        email: `dup.user${TEST_DOMAIN}`,
        password: 'Password123',
      });

    const dupRes = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Second User',
        email: `  DUP.USER${TEST_DOMAIN.toUpperCase()} `,
        password: 'Password456',
      });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('CONFLICT');
  });

  it('TC02 – enforces PostgreSQL email uniqueness under simultaneous parallel registration requests', async () => {
    const email = `concurrent.dup${TEST_DOMAIN}`;
    const [resA, resB] = await Promise.all([
      request(app).post('/api/auth/register').send({
        name: 'Parallel User A',
        email,
        password: 'Password123',
      }),
      request(app).post('/api/auth/register').send({
        name: 'Parallel User B',
        email: email.toUpperCase(),
        password: 'Password123',
      }),
    ]);

    expect([resA.status, resB.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const matches = await prisma.user.findMany({ where: { email } });
    expect(matches).toHaveLength(1);
  });

  it('TC81 – safely handles SQL injection payloads in registration and login fields', async () => {
    const maliciousName = "Robert'; DROP TABLE users; --";
    const email = `sqli.auth${TEST_DOMAIN}`;

    const regRes = await request(app).post('/api/auth/register').send({
      name: maliciousName,
      email,
      password: 'Password123',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.name).toBe(maliciousName);

    const sqliLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: "' OR '1'='1", password: 'Password123' });
    expect(sqliLoginRes.status).toBe(400);

    const dbUser = await prisma.user.findUnique({ where: { email } });
    expect(dbUser?.name).toBe(maliciousName);
  });

  it('rejects weak registration input with 400 and does not insert a DB row', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Weak User',
        email: `weak.user${TEST_DOMAIN}`,
        password: 'abc',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');

    const dbUser = await prisma.user.findUnique({
      where: { email: `weak.user${TEST_DOMAIN}` },
    });
    expect(dbUser).toBeNull();
  });

  it('logs in a persisted PostgreSQL user and returns identical 401 on wrong email vs wrong password', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Login User',
        email: `login.user${TEST_DOMAIN}`,
        password: 'Password123',
      });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: `LOGIN.USER${TEST_DOMAIN}`,
        password: 'Password123',
      });

    expect(loginRes.status).toBe(200);
    expect(typeof loginRes.body.token).toBe('string');
    const decoded = jwt.decode(loginRes.body.token) as jwt.JwtPayload;
    expect(decoded.email).toBe(`login.user${TEST_DOMAIN}`);
    expect(decoded.role).toBe('USER');

    const badEmailRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: `nobody${TEST_DOMAIN}`,
        password: 'Password123',
      });

    const badPasswordRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: `login.user${TEST_DOMAIN}`,
        password: 'WrongPassword1',
      });

    expect(badEmailRes.status).toBe(401);
    expect(badPasswordRes.status).toBe(401);
    expect(badEmailRes.body.error.message).toBe(badPasswordRes.body.error.message);
  });
});
