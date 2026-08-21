import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import { workersService } from './workers.service';
import { getPaginationOptions } from '../../utils/pagination';

export class WorkersController {
  async findAll(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const pagination = getPaginationOptions(req);
      const result = await workersService.findAll(pagination);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async findById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const worker = await workersService.findById(req.params.id as string);
      res.status(200).json(worker);
    } catch (error) {
      next(error);
    }
  }

  async getHeartbeats(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const heartbeats = await workersService.getHeartbeats(req.params.id as string, limit);
      res.status(200).json(heartbeats);
    } catch (error) {
      next(error);
    }
  }
}

export const workersController = new WorkersController();
