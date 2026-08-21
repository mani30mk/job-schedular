import mongoose, { Schema, Document, Types } from 'mongoose';
import { validateTransition } from '../utils/jobStateMachine';

export type JobStatus = 'queued' | 'scheduled' | 'claimed' | 'running' | 'completed' | 'failed' | 'dead';
export type JobType = 'immediate' | 'delayed' | 'scheduled' | 'recurring' | 'batch';

export interface IJob extends Document {
  queueId: Types.ObjectId;
  type: JobType;
  status: JobStatus;
  name: string;
  payload: Record<string, any>;
  priority: number;
  run_at: Date;
  cronExpression: string | null; // for recurring jobs
  workerId: Types.ObjectId | null;
  claimedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  attemptCount: number;
  maxRetries: number;
  idempotencyKey: string | null;
  result: Record<string, any> | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const JobSchema = new Schema<IJob>(
  {
    queueId: {
      type: Schema.Types.ObjectId,
      ref: 'Queue',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['immediate', 'delayed', 'scheduled', 'recurring', 'batch'],
      required: true,
    },
    status: {
      type: String,
      enum: ['queued', 'scheduled', 'claimed', 'running', 'completed', 'failed', 'dead'],
      default: 'queued',
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    payload: {
      type: Schema.Types.Mixed,
      default: {},
    },
    priority: {
      type: Number,
      default: 0,
      min: -100,
      max: 100,
    },
    run_at: {
      type: Date,
      default: Date.now,
      index: true,
    },
    cronExpression: {
      type: String,
      default: null,
    },
    workerId: {
      type: Schema.Types.ObjectId,
      ref: 'Worker',
      default: null,
    },
    claimedAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    attemptCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxRetries: {
      type: Number,
      default: 3,
      min: 0,
    },
    idempotencyKey: {
      type: String,
      default: undefined,
    },
    result: {
      type: Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// The critical compound index for the claim query — this is what makes job polling fast
JobSchema.index({ queueId: 1, status: 1, priority: -1, run_at: 1 });

// Idempotency key must be unique when present
JobSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

// Worker lookup
JobSchema.index({ workerId: 1, status: 1 });

/**
 * State machine guard — validates every status transition.
 * Prevents illegal transitions (e.g. completed → running) from silently corrupting job state.
 * Skips validation when the current document can't be found (atomic claim race — expected).
 */
JobSchema.pre('findOneAndUpdate', async function (next) {
  const update = this.getUpdate() as Record<string, any>;
  const newStatus = update?.$set?.status as JobStatus | undefined;

  // No status change — nothing to validate
  if (!newStatus) return next();

  try {
    const filter = this.getFilter();
    const currentDoc = await mongoose.model('Job').findOne(filter).select('status').lean();

    // Document not found — let the query return null naturally (atomic claim race)
    if (!currentDoc) return next();

    const currentStatus = (currentDoc as any).status as JobStatus;

    // Same status — no transition to validate
    if (currentStatus === newStatus) return next();

    validateTransition(currentStatus, newStatus);
    next();
  } catch (error) {
    next(error as Error);
  }
});

export const Job = mongoose.model<IJob>('Job', JobSchema);

