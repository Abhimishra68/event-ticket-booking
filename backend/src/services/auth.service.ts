import bcrypt from 'bcryptjs';
import { ConflictError } from '../errors/app-error';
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

export class AuthService {
  private readonly bcryptSaltRounds: number;

  constructor(
    protected readonly userRepository: UserRepository,
    protected readonly config: AuthServiceConfig,
  ) {
    this.bcryptSaltRounds = config.bcryptSaltRounds ?? DEFAULT_BCRYPT_SALT_ROUNDS;
  }

  async register(input: RegisterInput): Promise<PublicUserDto> {
    const normalizedName = input.name.trim();
    const normalizedEmail = normalizeEmail(input.email);

    const existing = await this.userRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, this.bcryptSaltRounds);
    const created = await this.userRepository.create({
      name: normalizedName,
      email: normalizedEmail,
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
