import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import { queuesService } from './queues.service';
import { getPaginationOptions } from '../../utils/pagination';

export class QueuesController {
  async findAll(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const pagination = getPaginationOptions(req);
      const result = await queuesService.findAll(req.userId!, pagination);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const queue = await queuesService.create(req.userId!, req.params.projectId as string, req.body);
      res.status(201).json(queue);
    } catch (error) {
      next(error);
    }
  }

  async findByProject(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const pagination = getPaginationOptions(req);
      const result = await queuesService.findByProject(req.userId!, req.params.projectId as string, pagination);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async findById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const queue = await queuesService.findById(req.params.id as string);
      res.status(200).json(queue);
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const queue = await queuesService.update(req.params.id as string, req.body);
      res.status(200).json(queue);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await queuesService.delete(req.params.id as string);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async getStats(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const stats = await queuesService.getStats(req.params.id as string);
      res.status(200).json(stats);
    } catch (error) {
      next(error);
    }
  }

  async getThroughput(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const hours = parseInt(req.query.hours as string) || 24;
      const throughput = await queuesService.getThroughput(req.params.id as string, hours);
      res.status(200).json(throughput);
    } catch (error) {
      next(error);
    }
  }
}

export const queuesController = new QueuesController();
