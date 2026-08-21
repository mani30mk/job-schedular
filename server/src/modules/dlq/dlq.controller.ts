import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import { dlqService } from './dlq.service';
import { getPaginationOptions } from '../../utils/pagination';

export class DlqController {
  async findAll(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const pagination = getPaginationOptions(req);
      const result = await dlqService.findAll(req.query as Record<string, any>, pagination);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async retry(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await dlqService.retry(req.params.id as string);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async getCount(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const count = await dlqService.getCount();
      res.status(200).json({ count });
    } catch (error) {
      next(error);
    }
  }
}

export const dlqController = new DlqController();
