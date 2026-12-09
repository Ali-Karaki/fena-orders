import { Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import type { EventJob } from './format.js';
import type { Mailer } from './mailer.js';

/**
 * Consumes order events from a BullMQ queue. A failure (the fail switch) throws, so BullMQ
 * retries with the job's backoff; after the last attempt the job stays in the failed set, the
 * stand-in for a dead-letter queue.
 */
export function startConsumer(
  redis: Redis,
  mailer: Mailer,
  { queue = 'notifications', prefix = 'fena', concurrency = 5 } = {},
): Worker<EventJob> {
  const worker = new Worker<EventJob>(
    queue,
    async (job) => {
      const result = await mailer.handle(job.data, job.attemptsMade + 1);
      if (result !== 'sent') console.log(`${job.data.name} ${job.data.eventId}: ${result}`);
      return result;
    },
    { connection: redis.duplicate(), prefix, concurrency },
  );
  worker.on('failed', (job, err) => {
    const left = (job?.opts.attempts ?? 1) - (job?.attemptsMade ?? 0);
    console.warn(`${job?.data.name} ${job?.id} failed: ${err.message}; ${left > 0 ? `${left} retries left` : 'giving up (in the failed set)'}`);
  });
  return worker;
}
