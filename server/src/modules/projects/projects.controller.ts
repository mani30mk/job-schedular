import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middleware/auth';
import { projectsService } from './projects.service';
import { getPaginationOptions } from '../../utils/pagination';

export class ProjectsController {
  async create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const project = await projectsService.create(req.userId!, req.body);
      res.status(201).json(project);
    } catch (error) {
      next(error);
    }
  }

  async findAll(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const pagination = getPaginationOptions(req);
      const result = await projectsService.findAll(req.userId!, pagination);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async findById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const project = await projectsService.findById(req.userId!, req.params.id as string);
      res.status(200).json(project);
    } catch (error) {
      next(error);
    }
  }

  async update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const project = await projectsService.update(req.userId!, req.params.id as string, req.body);
      res.status(200).json(project);
    } catch (error) {
      next(error);
    }
  }

  async delete(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await projectsService.delete(req.userId!, req.params.id as string);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }
}

export const projectsController = new ProjectsController();
