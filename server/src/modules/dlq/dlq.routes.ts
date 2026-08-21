import { Router } from 'express';
import { dlqController } from './dlq.controller';
import { authMiddleware } from '../../middleware/auth';

const router = Router();

router.use(authMiddleware);

router.get('/dlq', dlqController.findAll.bind(dlqController));
router.get('/dlq/count', dlqController.getCount.bind(dlqController));
router.post('/dlq/:id/retry', dlqController.retry.bind(dlqController));

export default router;
