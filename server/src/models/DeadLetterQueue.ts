import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IDeadLetterQueue extends Document {
  originalJobId: Types.ObjectId;
  queueId: Types.ObjectId;
  name: string;
  type: string;
  payload: Record<string, any>;
  error: string;
  attemptCount: number;
  failedAt: Date;
  retriedAt: Date | null;
  isRetried: boolean;
  createdAt: Date;
}

const DeadLetterQueueSchema = new Schema<IDeadLetterQueue>(
  {
    originalJobId: {
      type: Schema.Types.ObjectId,
      ref: 'Job',
      required: true,
      index: true,
    },
    queueId: {
      type: Schema.Types.ObjectId,
      ref: 'Queue',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      required: true,
    },
    payload: {
      type: Schema.Types.Mixed,
      default: {},
    },
    error: {
      type: String,
      required: true,
    },
    attemptCount: {
      type: Number,
      required: true,
    },
    failedAt: {
      type: Date,
      default: Date.now,
    },
    retriedAt: {
      type: Date,
      default: null,
    },
    isRetried: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

export const DeadLetterQueue = mongoose.model<IDeadLetterQueue>('DeadLetterQueue', DeadLetterQueueSchema);
