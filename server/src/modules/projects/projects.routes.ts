import { Router } from 'express';
import { projectsController } from './projects.controller';
import { authMiddleware } from '../../middleware/auth';
import { tenantScope } from '../../middleware/tenantScope';
import { validate } from '../../middleware/validate';
import { createProjectSchema, updateProjectSchema } from './projects.validation';

const router = Router();

router.use(authMiddleware);

router.post('/projects', validate(createProjectSchema), projectsController.create.bind(projectsController));
router.get('/projects', projectsController.findAll.bind(projectsController));
router.get('/projects/:id', tenantScope('project'), projectsController.findById.bind(projectsController));
router.patch('/projects/:id', tenantScope('project'), validate(updateProjectSchema), projectsController.update.bind(projectsController));
router.delete('/projects/:id', tenantScope('project'), projectsController.delete.bind(projectsController));

export default router;
