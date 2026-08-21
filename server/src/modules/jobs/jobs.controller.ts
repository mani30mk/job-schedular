import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import { jobsService } from './jobs.service';
import { getPaginationOptions } from '../../utils/pagination';

export class JobsController {
  async create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      // Accept Idempotency-Key from HTTP header (end-to-end deduplication)
      const headerKey = req.headers['idempotency-key'] as string | undefined;
      if (headerKey && !req.body.idempotencyKey) {
        req.body.idempotencyKey = headerKey;
      }

      const result = await jobsService.create(req.params.queueId as string, req.body);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  }

  async findAll(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const pagination = getPaginationOptions(req);
      const result = await jobsService.findAll(req.query as Record<string, any>, pagination);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async findById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const job = await jobsService.findById(req.params.id as string);
      res.status(200).json(job);
    } catch (error) {
      next(error);
    }
  }

  async getExecutions(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const executions = await jobsService.getExecutions(req.params.id as string);
      res.status(200).json(executions);
    } catch (error) {
      next(error);
    }
  }

  async retry(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const job = await jobsService.retry(req.params.id as string);
      res.status(200).json(job);
    } catch (error) {
      next(error);
    }
  }

  async getOverviewStats(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const stats = await jobsService.getOverviewStats();
      res.status(200).json(stats);
    } catch (error) {
      next(error);
    }
  }
}

export const jobsController = new JobsController();
