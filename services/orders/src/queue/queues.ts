import type { JobsOptions } from 'bullmq';

/**
 * Queue names and job shapes: the contract between Orders and whoever consumes its events.
 * Locally one Redis carries everything; in production events go to SNS with an SQS queue
 * per consumer, and only Orders' own jobs stay on BullMQ.
 */

/** Orders' own background work (process refund). */
export const ORDERS_JOBS_QUEUE = 'orders-jobs';

/** Queues subscribed to order events, one per consuming service (an SNS subscription stand-in). */
export const EVENT_QUEUES = ['notifications'] as const;

/** Every queue key in Redis starts with this. */
export const QUEUE_PREFIX = 'fena';

/** What a consumer receives for every order event. */
export interface OrderEventJob {
  /** The outbox row id: stable across re-publishes, so consumers can drop duplicates. */
  eventId: string;
  name: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

/**
 * Retries for event deliveries. Consumers own them (plan B4); with BullMQ they have to be set
 * when the job is added, so the producer sets what an SQS redrive policy would: 8 tries with
 * exponential backoff, then the job stays in the failed set (the dead-letter stand-in).
 * Completed jobs are kept a day, so a re-publish of the same event id is ignored.
 */
export const EVENT_JOB_OPTIONS: JobsOptions = {
  attempts: 8,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: { age: 24 * 3600 },
  removeOnFail: false,
};

export const INTERNAL_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: { age: 24 * 3600 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

/** ioredis options from a redis:// URL. */
export function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0,
  };
}
