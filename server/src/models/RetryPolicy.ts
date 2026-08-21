import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IRetryPolicy extends Document {
  queueId: Types.ObjectId;
  strategy: 'fixed' | 'linear' | 'exponential';
  baseDelay: number; // milliseconds
  maxDelay: number; // milliseconds (cap for exponential)
  maxRetries: number;
  jitter: boolean; // add randomness to avoid thundering herd
  createdAt: Date;
  updatedAt: Date;
}

const RetryPolicySchema = new Schema<IRetryPolicy>(
  {
    queueId: {
      type: Schema.Types.ObjectId,
      ref: 'Queue',
      required: true,
      unique: true,
    },
    strategy: {
      type: String,
      enum: ['fixed', 'linear', 'exponential'],
      default: 'exponential',
    },
    baseDelay: {
      type: Number,
      default: 1000, // 1 second
      min: 100,
    },
    maxDelay: {
      type: Number,
      default: 300000, // 5 minutes
    },
    maxRetries: {
      type: Number,
      default: 3,
      min: 0,
      max: 50,
    },
    jitter: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

export const RetryPolicy = mongoose.model<IRetryPolicy>('RetryPolicy', RetryPolicySchema);
