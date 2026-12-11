import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/app-error';
import type { EventService } from '../services/event.service';

export class EventController {
  constructor(private readonly eventService: EventService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const events = await this.eventService.listEvents(
        req.query as Record<string, unknown>,
        req.user.role,
      );
      res.status(200).json(events);
    } catch (error) {
      next(error);
    }
  };

  search = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const events = await this.eventService.searchEvents(req.query as Record<string, unknown>);
      res.status(200).json(events);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const event = await this.eventService.createEvent(req.body);
      res.status(201).json(event);
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? '');
      const event = await this.eventService.updateEvent(id, req.body);
      res.status(200).json(event);
    } catch (error) {
      next(error);
    }
  };

  addSeats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? '');
      const event = await this.eventService.addSeats(id, req.body);
      res.status(200).json(event);
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = String(req.params.id ?? '');
      const result = await this.eventService.deleteEvent(id);
      res.status(200).json({
        message: 'Event soft-deleted and confirmed bookings cancelled',
        ...result,
      });
    } catch (error) {
      next(error);
    }
  };
}
