import type { NextFunction, Request, Response } from 'express';
import type { EventService } from '../services/event.service';

export class EventController {
  constructor(private readonly eventService: EventService) {}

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
