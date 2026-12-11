import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import {
  ConflictError,
  UnauthorizedError,
  ValidationError,
  type ErrorDetail,
} from '../errors/app-error';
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
const DEFAULT_JWT_EXPIRES_IN = '1h';
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
// Used when email is not found so response timing stays comparable to a real bcrypt check.
const DUMMY_BCRYPT_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8l1Q6eH5zQ3c7qYqP9Z1M4k9mQe7W2';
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

function validateLoginInput(input: LoginInput): { email: string; password: string } {
  const details: ErrorDetail[] = [];

  const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
  if (!EMAIL_REGEX.test(email)) {
    details.push({ field: 'email', message: 'A valid email address is required' });
  }

  const password = typeof input.password === 'string' ? input.password : '';
  if (password.length === 0) {
    details.push({ field: 'password', message: 'Password is required' });
  }

  if (details.length > 0) {
    throw new ValidationError('Invalid login credentials format', details);
  }

  return { email, password };
}

export class AuthService {
  private readonly bcryptSaltRounds: number;
  private readonly jwtExpiresIn: string;

  constructor(
    protected readonly userRepository: UserRepository,
    protected readonly config: AuthServiceConfig,
  ) {
    this.bcryptSaltRounds = config.bcryptSaltRounds ?? DEFAULT_BCRYPT_SALT_ROUNDS;
    this.jwtExpiresIn = config.jwtExpiresIn ?? DEFAULT_JWT_EXPIRES_IN;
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

  async login(input: LoginInput): Promise<LoginResult> {
    const { email, password } = validateLoginInput(input);
    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
    }

    const token = jwt.sign(
      { sub: user.id, email: user.email, role: user.role },
      this.config.jwtSecret,
      { expiresIn: this.jwtExpiresIn as SignOptions['expiresIn'] },
    );

    return {
      token,
      expiresIn: this.jwtExpiresIn,
      user: toPublicUser(user),
    };
  }
}
