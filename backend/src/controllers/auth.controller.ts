import type { NextFunction, Request, Response } from 'express';
import type { AuthService } from '../services/auth.service';
import { loginBodySchema, registerBodySchema } from '../validators/auth.validator';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = registerBodySchema.parse(req.body);
      const user = await this.authService.register(parsed);
      res.status(201).json(user);
    } catch (error) {
      next(error);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = loginBodySchema.parse(req.body);
      const result = await this.authService.login(parsed);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
