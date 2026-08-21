import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IQueue extends Document {
  name: string;
  projectId: Types.ObjectId;
  description: string;
  concurrency: number; // max parallel jobs per queue
  isPaused: boolean;
  priority: number; // default priority for jobs in this queue
  retryPolicyId: Types.ObjectId;
  rateLimitPerMinute: number; // 0 = unlimited
  createdAt: Date;
  updatedAt: Date;
}

const QueueSchema = new Schema<IQueue>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    projectId: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      index: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    concurrency: {
      type: Number,
      default: 10,
      min: 1,
      max: 1000,
    },
    isPaused: {
      type: Boolean,
      default: false,
    },
    priority: {
      type: Number,
      default: 0,
      min: -100,
      max: 100,
    },
    retryPolicyId: {
      type: Schema.Types.ObjectId,
      ref: 'RetryPolicy',
    },
    rateLimitPerMinute: {
      type: Number,
      default: 0, // 0 = unlimited
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Unique queue name within a project
QueueSchema.index({ projectId: 1, name: 1 }, { unique: true });

export const Queue = mongoose.model<IQueue>('Queue', QueueSchema);
