import { Router } from 'express';
import { queuesController } from './queues.controller';
import { authMiddleware } from '../../middleware/auth';
import { tenantScope } from '../../middleware/tenantScope';
import { validate } from '../../middleware/validate';
import { createQueueSchema, updateQueueSchema } from './queues.validation';

const router = Router();

router.use(authMiddleware);

// List all user's queues across projects
router.get('/queues', queuesController.findAll.bind(queuesController));

// Queue CRUD within a project
router.post(
  '/projects/:projectId/queues',
  validate(createQueueSchema),
  queuesController.create.bind(queuesController)
);
router.get(
  '/projects/:projectId/queues',
  queuesController.findByProject.bind(queuesController)
);

// Queue operations by ID (tenant-scoped)
router.get('/queues/:id', tenantScope('queue'), queuesController.findById.bind(queuesController));
router.patch(
  '/queues/:id',
  tenantScope('queue'),
  validate(updateQueueSchema),
  queuesController.update.bind(queuesController)
);
router.delete('/queues/:id', tenantScope('queue'), queuesController.delete.bind(queuesController));
router.get('/queues/:id/stats', tenantScope('queue'), queuesController.getStats.bind(queuesController));
router.get('/queues/:id/throughput', tenantScope('queue'), queuesController.getThroughput.bind(queuesController));

export default router;
