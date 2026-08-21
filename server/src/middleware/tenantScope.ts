import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth';
import { Project, Queue, Job } from '../models';

/**
 * Tenant Isolation Middleware
 *
 * MongoDB has no native row-level security (unlike PostgreSQL's RLS).
 * This middleware ensures every request is scoped to the authenticated user's data,
 * preventing cross-tenant access.
 *
 * Usage:
 *   router.get('/projects/:id', authMiddleware, tenantScope('project'), controller)
 *   router.get('/queues/:id', authMiddleware, tenantScope('queue'), controller)
 */

type ResourceType = 'project' | 'queue' | 'job';

/**
 * Verify that the requested resource belongs to the authenticated user.
 * Attaches the verified resource to `req.tenantResource` for downstream use.
 */
export function tenantScope(resourceType: ResourceType) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required',
        },
      });
      return;
    }

    try {
      const resourceId = req.params.id || req.params.projectId || req.params.queueId;

      if (!resourceId) {
        return next(); // No resource ID in params — skip scope check
      }

      let isOwner = false;

      switch (resourceType) {
        case 'project': {
          const project = await Project.findOne({ _id: resourceId, userId });
          isOwner = !!project;
          break;
        }

        case 'queue': {
          const queue = await Queue.findById(resourceId).populate('projectId');
          if (queue) {
            const project = await Project.findOne({ _id: queue.projectId, userId });
            isOwner = !!project;
          }
          break;
        }

        case 'job': {
          const job = await Job.findById(resourceId).populate('queueId');
          if (job) {
            const queue = await Queue.findById(job.queueId);
            if (queue) {
              const project = await Project.findOne({ _id: queue.projectId, userId });
              isOwner = !!project;
            }
          }
          break;
        }
      }

      if (!isOwner) {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'You do not have access to this resource',
          },
        });
        return;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
