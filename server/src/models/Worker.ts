import mongoose, { Schema, Document } from 'mongoose';

export interface IWorker extends Document {
  name: string;
  hostname: string;
  pid: number;
  status: 'active' | 'idle' | 'dead';
  currentJobs: number;
  maxConcurrency: number;
  lastHeartbeat: Date;
  startedAt: Date;
  stoppedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const WorkerSchema = new Schema<IWorker>(
  {
    name: {
      type: String,
      required: true,
      unique: true,
    },
    hostname: {
      type: String,
      required: true,
    },
    pid: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'idle', 'dead'],
      default: 'idle',
      index: true,
    },
    currentJobs: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxConcurrency: {
      type: Number,
      default: 5,
    },
    lastHeartbeat: {
      type: Date,
      default: Date.now,
      index: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    stoppedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const Worker = mongoose.model<IWorker>('Worker', WorkerSchema);
