import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IWorkerHeartbeat extends Document {
  workerId: Types.ObjectId;
  currentJobs: number;
  memoryUsage: number; // MB
  cpuUsage: number; // percentage
  timestamp: Date;
}

const WorkerHeartbeatSchema = new Schema<IWorkerHeartbeat>(
  {
    workerId: {
      type: Schema.Types.ObjectId,
      ref: 'Worker',
      required: true,
      index: true,
    },
    currentJobs: {
      type: Number,
      default: 0,
    },
    memoryUsage: {
      type: Number,
      default: 0,
    },
    cpuUsage: {
      type: Number,
      default: 0,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
  }
);

// TTL index: auto-delete heartbeats older than 24 hours
WorkerHeartbeatSchema.index({ timestamp: 1 }, { expireAfterSeconds: 86400 });

// Efficient query for recent heartbeats per worker
WorkerHeartbeatSchema.index({ workerId: 1, timestamp: -1 });

export const WorkerHeartbeat = mongoose.model<IWorkerHeartbeat>('WorkerHeartbeat', WorkerHeartbeatSchema);
