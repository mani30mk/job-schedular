import { Router } from 'express';
import { jobsController } from './jobs.controller';
import { authMiddleware } from '../../middleware/auth';
import { tenantScope } from '../../middleware/tenantScope';
import { validate } from '../../middleware/validate';
import { createJobSchema } from './jobs.validation';

const router = Router();

router.use(authMiddleware);

// Create jobs in a queue
router.post(
  '/queues/:queueId/jobs',
  validate(createJobSchema),
  jobsController.create.bind(jobsController)
);

// List/filter jobs
router.get('/jobs', jobsController.findAll.bind(jobsController));

// Job detail + executions (tenant-scoped)
router.get('/jobs/:id', tenantScope('job'), jobsController.findById.bind(jobsController));
router.get('/jobs/:id/executions', tenantScope('job'), jobsController.getExecutions.bind(jobsController));

// Manual retry (tenant-scoped)
router.post('/jobs/:id/retry', tenantScope('job'), jobsController.retry.bind(jobsController));

// Dashboard overview stats
router.get('/stats/overview', jobsController.getOverviewStats.bind(jobsController));

export default router;
