import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IJobExecution extends Document {
  jobId: Types.ObjectId;
  workerId: Types.ObjectId;
  attempt: number;
  status: 'running' | 'completed' | 'failed';
  startedAt: Date;
  finishedAt: Date | null;
  duration: number | null; // milliseconds
  result: Record<string, any> | null;
  error: string | null;
  createdAt: Date;
}

const JobExecutionSchema = new Schema<IJobExecution>(
  {
    jobId: {
      type: Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
      index: true,
    },
    workerId: {
      type: Schema.Types.ObjectId,
      ref: 'Worker',
      required: true,
    },
    attempt: {
      type: Number,
      required: true,
      min: 1,
    },
    status: {
      type: String,
      enum: ['running', 'completed', 'failed'],
      default: 'running',
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    finishedAt: {
      type: Date,
      default: null,
    },
    duration: {
      type: Number,
      default: null,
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
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Efficiently query execution history for a job
JobExecutionSchema.index({ jobId: 1, attempt: 1 });

export const JobExecution = mongoose.model<IJobExecution>('JobExecution', JobExecutionSchema);
