import { randomUUID } from 'node:crypto';
import { ConflictError } from '../../src/errors/app-error';
import type {
  CreateUserInput,
  UserRecord,
  UserRepository,
} from '../../src/repositories/user.repository';

/**
 * In-memory UserRepository fake for fast, isolated AuthService unit tests.
 */
export class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<string, UserRecord>();

  async findByEmail(email: string): Promise<UserRecord | null> {
    for (const user of this.users.values()) {
      if (user.email === email) {
        return { ...user };
      }
    }
    return null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const user = this.users.get(id);
    return user ? { ...user } : null;
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    const existing = await this.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const now = new Date();
    const record: UserRecord = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      passwordHash: input.passwordHash,
      role: input.role,
      createdAt: now,
      updatedAt: now,
    };

    this.users.set(record.id, record);
    return { ...record };
  }
}
