import mongoose from 'mongoose';
import { Project, Queue, Job, RetryPolicy, DeadLetterQueue, JobExecution } from '../../models';
import { CreateProjectInput, UpdateProjectInput } from './projects.validation';
import { PaginationOptions, createPaginatedResult } from '../../utils/pagination';

export class ProjectsService {
  async create(userId: string, input: CreateProjectInput) {
    const project = await Project.create({
      name: input.name,
      description: input.description,
      userId,
    });
    return project;
  }

  async findAll(userId: string, pagination: PaginationOptions) {
    const [projects, total] = await Promise.all([
      Project.find({ userId })
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Project.countDocuments({ userId }),
    ]);

    return createPaginatedResult(projects, total, pagination);
  }

  async findById(userId: string, projectId: string) {
    const project = await Project.findOne({ _id: projectId, userId });
    if (!project) {
      throw Object.assign(new Error('Project not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }
    return project;
  }

  async update(userId: string, projectId: string, input: UpdateProjectInput) {
    const project = await Project.findOneAndUpdate(
      { _id: projectId, userId },
      { $set: input },
      { new: true, runValidators: true }
    );

    if (!project) {
      throw Object.assign(new Error('Project not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    return project;
  }

  async delete(userId: string, projectId: string) {
    const project = await Project.findOne({ _id: projectId, userId });
    if (!project) {
      throw Object.assign(new Error('Project not found'), {
        statusCode: 404,
        code: 'NOT_FOUND',
      });
    }

    // Transactional cascade: all-or-nothing deletion prevents orphaned records
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const queues = await Queue.find({ projectId }).session(session);
        const queueIds = queues.map((q) => q._id);

        if (queueIds.length > 0) {
          const jobs = await Job.find({ queueId: { $in: queueIds } }).session(session);
          const jobIds = jobs.map((j) => j._id);

          await Promise.all([
            JobExecution.deleteMany({ jobId: { $in: jobIds } }, { session }),
            DeadLetterQueue.deleteMany({ queueId: { $in: queueIds } }, { session }),
            Job.deleteMany({ queueId: { $in: queueIds } }, { session }),
            RetryPolicy.deleteMany({ queueId: { $in: queueIds } }, { session }),
            Queue.deleteMany({ projectId }, { session }),
          ]);
        }

        await Project.deleteOne({ _id: projectId }, { session });
      });
    } finally {
      await session.endSession();
    }

    return { message: 'Project and all related data deleted successfully' };
  }
}

export const projectsService = new ProjectsService();
