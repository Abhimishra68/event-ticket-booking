import bcrypt from 'bcryptjs';
import { ConflictError, ValidationError } from '../../src/errors/app-error';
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
        caseName: 'blank name',
        input: { name: '   ', email: 'alice@example.com', password: 'Password123' },
      },
      {
        caseName: 'invalid email',
        input: { name: 'Alice', email: 'not-an-email', password: 'Password123' },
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
    ])('throws ValidationError (400) for $caseName', async ({ input }) => {
      const { authService } = createAuthService();

      const promise = authService.register(input);

      await expect(promise).rejects.toThrow(ValidationError);
      await expect(promise).rejects.toMatchObject({
        statusCode: 400,
        details: expect.arrayContaining([expect.objectContaining({ message: expect.any(String) })]),
      });
    });
  });
});
