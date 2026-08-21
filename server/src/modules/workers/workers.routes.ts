import { Router } from 'express';
import { workersController } from './workers.controller';
import { authMiddleware } from '../../middleware/auth';

const router = Router();

router.use(authMiddleware);

router.get('/workers', workersController.findAll.bind(workersController));
router.get('/workers/:id', workersController.findById.bind(workersController));
router.get('/workers/:id/heartbeats', workersController.getHeartbeats.bind(workersController));

export default router;
