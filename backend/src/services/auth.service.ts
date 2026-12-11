import type { UserRepository, UserRole } from '../repositories/user.repository';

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

export class AuthService {
  constructor(
    protected readonly userRepository: UserRepository,
    protected readonly config: AuthServiceConfig,
  ) {}

  async register(_input: RegisterInput): Promise<PublicUserDto> {
    void _input;
    throw new Error('Not implemented');
  }

  async login(_input: LoginInput): Promise<LoginResult> {
    void _input;
    throw new Error('Not implemented');
  }
}
