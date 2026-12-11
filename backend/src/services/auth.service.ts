import bcrypt from 'bcryptjs';
import { ConflictError, ValidationError, type ErrorDetail } from '../errors/app-error';
import type { UserRecord, UserRepository, UserRole } from '../repositories/user.repository';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface PublicUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}

export interface LoginResult {
  token: string;
  expiresIn: string;
  user: PublicUserDto;
}

export interface AuthServiceConfig {
  jwtSecret: string;
  jwtExpiresIn?: string;
  bcryptSaltRounds?: number;
}

const DEFAULT_BCRYPT_SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toPublicUser(user: UserRecord): PublicUserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function validateRegisterInput(input: RegisterInput): {
  name: string;
  email: string;
  password: string;
} {
  const details: ErrorDetail[] = [];

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length === 0 || name.length > 120) {
    details.push({ field: 'name', message: 'Name must be between 1 and 120 characters' });
  }

  const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
  if (!EMAIL_REGEX.test(email) || email.length > 255) {
    details.push({ field: 'email', message: 'A valid email address is required' });
  }

  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    details.push({
      field: 'password',
      message: 'Password must be at least 8 characters and include a letter and a number',
    });
  }

  if (details.length > 0) {
    throw new ValidationError('Invalid registration data', details);
  }

  return { name, email, password };
}

export class AuthService {
  private readonly bcryptSaltRounds: number;

  constructor(
    protected readonly userRepository: UserRepository,
    protected readonly config: AuthServiceConfig,
  ) {
    this.bcryptSaltRounds = config.bcryptSaltRounds ?? DEFAULT_BCRYPT_SALT_ROUNDS;
  }

  async register(input: RegisterInput): Promise<PublicUserDto> {
    const { name, email, password } = validateRegisterInput(input);

    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(password, this.bcryptSaltRounds);
    const created = await this.userRepository.create({
      name,
      email,
      passwordHash,
      role: 'USER',
    });

    return toPublicUser(created);
  }

  async login(_input: LoginInput): Promise<LoginResult> {
    void _input;
    throw new Error('Not implemented');
  }
}
