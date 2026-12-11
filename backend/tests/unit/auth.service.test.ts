import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ConflictError, UnauthorizedError, ValidationError } from '../../src/errors/app-error';
import { AuthService } from '../../src/services/auth.service';
import { InMemoryUserRepository } from '../fakes/in-memory-user.repository';

const TEST_JWT_SECRET = 'test-jwt-secret-at-least-32-characters-long';

function createAuthService() {
  const userRepository = new InMemoryUserRepository();
  const authService = new AuthService(userRepository, {
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '1h',
    bcryptSaltRounds: 4,
  });
  return { authService, userRepository };
}

describe('AuthService', () => {
  describe('register', () => {
    it('creates a user with bcrypt-hashed password, USER role, and never returns passwordHash', async () => {
      const { authService, userRepository } = createAuthService();

      const result = await authService.register({
        name: 'Alice Johnson',
        email: 'alice@example.com',
        password: 'Password123',
      });

      expect(result).toEqual({
        id: expect.any(String),
        name: 'Alice Johnson',
        email: 'alice@example.com',
        role: 'USER',
        createdAt: expect.any(Date),
      });
      expect('passwordHash' in result).toBe(false);
      expect('password' in result).toBe(false);

      const stored = await userRepository.findByEmail('alice@example.com');
      expect(stored).not.toBeNull();
      expect(stored?.passwordHash).not.toBe('Password123');
      await expect(bcrypt.compare('Password123', stored!.passwordHash)).resolves.toBe(true);
    });

    it('ignores any role field passed in input and always registers as USER', async () => {
      const { authService, userRepository } = createAuthService();

      const maliciousInput = {
        name: 'Bob Escalator',
        email: 'bob@example.com',
        password: 'Password123',
        role: 'ADMIN',
      };

      const result = await authService.register(maliciousInput);

      expect(result.role).toBe('USER');
      const stored = await userRepository.findByEmail('bob@example.com');
      expect(stored?.role).toBe('USER');
    });

    it('normalizes email by trimming whitespace and lowercasing', async () => {
      const { authService, userRepository } = createAuthService();

      const result = await authService.register({
        name: '  Alice Johnson  ',
        email: '  Alice.Johnson@Example.COM  ',
        password: 'Password123',
      });

      expect(result.name).toBe('Alice Johnson');
      expect(result.email).toBe('alice.johnson@example.com');
      await expect(userRepository.findByEmail('alice.johnson@example.com')).resolves.not.toBeNull();
    });

    it('throws ConflictError (409) when registering a duplicate email with different casing', async () => {
      const { authService } = createAuthService();

      await authService.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      });

      const duplicatePromise = authService.register({
        name: 'Alice Clone',
        email: '  ALICE@Example.COM ',
        password: 'Password456',
      });

      await expect(duplicatePromise).rejects.toThrow(ConflictError);
      await expect(duplicatePromise).rejects.toMatchObject({ statusCode: 409 });
    });

    it.each([
      {
        caseName: 'missing name field (TC04)',
        input: { email: 'alice@example.com', password: 'Password123' } as unknown as {
          name: string;
          email: string;
          password: string;
        },
      },
      {
        caseName: 'missing email field (TC04)',
        input: { name: 'Alice', password: 'Password123' } as unknown as {
          name: string;
          email: string;
          password: string;
        },
      },
      {
        caseName: 'missing password field (TC04)',
        input: { name: 'Alice', email: 'alice@example.com' } as unknown as {
          name: string;
          email: string;
          password: string;
        },
      },
      {
        caseName: 'blank name',
        input: { name: '   ', email: 'alice@example.com', password: 'Password123' },
      },
      {
        caseName: 'malformed email "abc" (TC05)',
        input: { name: 'Alice', email: 'abc', password: 'Password123' },
      },
      {
        caseName: 'malformed email "abc@" (TC05)',
        input: { name: 'Alice', email: 'abc@', password: 'Password123' },
      },
      {
        caseName: 'malformed email "abc.com" (TC05)',
        input: { name: 'Alice', email: 'abc.com', password: 'Password123' },
      },
      {
        caseName: 'empty password (TC06)',
        input: { name: 'Alice', email: 'alice@example.com', password: '' },
      },
      {
        caseName: 'password shorter than 8 characters',
        input: { name: 'Alice', email: 'alice@example.com', password: 'Pass1' },
      },
      {
        caseName: 'password missing a digit',
        input: { name: 'Alice', email: 'alice@example.com', password: 'PasswordOnly' },
      },
      {
        caseName: 'password missing a letter',
        input: { name: 'Alice', email: 'alice@example.com', password: '12345678' },
      },
    ])('throws ValidationError (400) for $caseName and persists no user', async ({ input }) => {
      const { authService, userRepository } = createAuthService();

      const promise = authService.register(input);

      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({
        statusCode: 400,
        details: expect.arrayContaining([expect.objectContaining({ message: expect.any(String) })]),
      });
      await expect(userRepository.findByEmail('alice@example.com')).resolves.toBeNull();
    });
  });

  describe('login', () => {
    it('returns a short-lived signed JWT and public user DTO on valid credentials', async () => {
      const { authService } = createAuthService();
      const created = await authService.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      });

      const result = await authService.login({
        email: '  ALICE@Example.com ',
        password: 'Password123',
      });

      expect(result.expiresIn).toBe('1h');
      expect(result.user).toEqual(created);
      expect('passwordHash' in result.user).toBe(false);

      const decoded = jwt.verify(result.token, TEST_JWT_SECRET) as jwt.JwtPayload;
      expect(decoded.sub).toBe(created.id);
      expect(decoded.email).toBe('alice@example.com');
      expect(decoded.role).toBe('USER');
      expect(typeof decoded.exp).toBe('number');
      expect(typeof decoded.iat).toBe('number');
      expect(decoded.exp! - decoded.iat!).toBe(3600);
    });

    it('returns the exact same 401 error message for unknown email and wrong password', async () => {
      const { authService } = createAuthService();
      await authService.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      });

      let unknownEmailError: unknown;
      try {
        await authService.login({ email: 'nobody@example.com', password: 'Password123' });
      } catch (err) {
        unknownEmailError = err;
      }

      let wrongPasswordError: unknown;
      try {
        await authService.login({ email: 'alice@example.com', password: 'WrongPassword1' });
      } catch (err) {
        wrongPasswordError = err;
      }

      expect(unknownEmailError).toBeInstanceOf(UnauthorizedError);
      expect(wrongPasswordError).toBeInstanceOf(UnauthorizedError);
      expect((unknownEmailError as UnauthorizedError).statusCode).toBe(401);
      expect((wrongPasswordError as UnauthorizedError).statusCode).toBe(401);
      expect((unknownEmailError as UnauthorizedError).message).toBe(
        (wrongPasswordError as UnauthorizedError).message,
      );
    });
  });

  describe('input length boundaries', () => {
    it('enforces exact password length boundaries (7 reject, 8 accept, 128 accept, 129 reject) and name boundaries (1..120)', async () => {
      const { authService } = createAuthService();

      await expect(
        authService.register({ name: 'B', email: 'short@example.com', password: 'A1bcdef' }),
      ).rejects.toThrow(ValidationError);

      await expect(
        authService.register({ name: 'B', email: 'exact8@example.com', password: 'A1bcdefg' }),
      ).resolves.toMatchObject({ role: 'USER' });

      await expect(
        authService.register({
          name: 'n'.repeat(120),
          email: 'max128@example.com',
          password: `A1${'a'.repeat(126)}`,
        }),
      ).resolves.toMatchObject({ name: 'n'.repeat(120) });

      await expect(
        authService.register({
          name: 'Valid',
          email: 'over128@example.com',
          password: `A1${'a'.repeat(127)}`,
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        authService.register({
          name: 'n'.repeat(121),
          email: 'name121@example.com',
          password: 'Password123',
        }),
      ).rejects.toThrow(ValidationError);
    });
  });
});
