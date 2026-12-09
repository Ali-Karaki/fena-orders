import { Queue, QueueEvents } from 'bullmq';
import { Redis } from 'ioredis';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { startConsumer } from './consumer.js';
import type { EventJob } from './format.js';
import { Mailer } from './mailer.js';

// Real BullMQ on Redis database 1, with its own queue name and short backoff.
const redis = new Redis(process.env.TEST_REDIS_URL ?? 'redis://localhost:16379/1', { maxRetriesPerRequest: null });
const QUEUE = 'notifications-test';
const PREFIX = 'fena-test';
const mailer = new Mailer(redis, () => {});
const worker = startConsumer(redis, mailer, { queue: QUEUE, prefix: PREFIX });
const queue = new Queue<EventJob>(QUEUE, { connection: redis.duplicate(), prefix: PREFIX });
const events = new QueueEvents(QUEUE, { connection: redis.duplicate(), prefix: PREFIX });

afterAll(async () => {
  await worker.close();
  await events.close();
  await queue.obliterate({ force: true });
  await queue.close();
  await redis.quit();
});
beforeEach(async () => {
  await queue.obliterate({ force: true });
  const keys = await redis.keys('notifications-stub:*');
  if (keys.length) await redis.del(...keys);
});

const paid = (eventId: string): EventJob => ({
  eventId,
  name: 'OrderPaid',
  occurredAt: '2026-12-09T12:00:00Z',
  payload: {
    orderId: 'o1',
    order: {
      number: 1042,
      customerEmail: 'amelia@example.com',
      currency: 'GBP',
      vatRatePercent: 20,
      coupon: null,
      lines: [{ productName: 'Gift Card', quantity: 1, backorderedQuantity: 0, totalMinor: 3119 }],
      netMinor: 2599,
      discountMinor: 0,
      vatMinor: 520,
      totalMinor: 3119,
    },
  },
});
const options = { attempts: 3, backoff: { type: 'fixed', delay: 50 }, removeOnFail: false } as const;
const sentCount = async () => (await mailer.recent()).length;

describe('the notifications consumer', () => {
  it('retries while the fail switch is on, then lands in the failed set without sending', async () => {
    await mailer.setFailing(true);
    const job = await queue.add('OrderPaid', paid('e1'), { ...options, jobId: 'e1' });
    await expect(job.waitUntilFinished(events, 5000)).rejects.toThrow();
    const failed = await queue.getJob('e1');
    expect(failed?.attemptsMade).toBe(3);
    expect(await failed?.getState()).toBe('failed');
    expect(await sentCount()).toBe(0);

    // Retrying a dead letter by hand once the problem is fixed sends it once.
    await mailer.setFailing(false);
    await failed!.retry();
    await failed!.waitUntilFinished(events, 5000);
    expect(await sentCount()).toBe(1);
  });

  it('sends once when the switch goes off between retries', async () => {
    await mailer.setFailing(true);
    const job = await queue.add('OrderPaid', paid('e2'), { ...options, backoff: { type: 'fixed', delay: 300 }, jobId: 'e2' });
    await new Promise((r) => setTimeout(r, 150)); // first attempt has failed
    await mailer.setFailing(false);
    await job.waitUntilFinished(events, 5000);
    expect((await queue.getJob('e2'))?.attemptsMade).toBeGreaterThanOrEqual(1);
    expect(await sentCount()).toBe(1);
  });

  it('waits longer before each retry (exponential backoff)', async () => {
    await mailer.setFailing(true);
    const starts: number[] = [];
    const onActive = ({ jobId }: { jobId: string }) => jobId === 'e4' && starts.push(Date.now());
    events.on('active', onActive);
    const job = await queue.add('OrderPaid', paid('e4'), {
      attempts: 4,
      backoff: { type: 'exponential', delay: 200 },
      removeOnFail: false,
      jobId: 'e4',
    });
    await expect(job.waitUntilFinished(events, 10_000)).rejects.toThrow();
    events.off('active', onActive);

    // Delays of 200, 400 and 800 ms between the four attempts (BullMQ adds some scheduling slack).
    const gaps = starts.slice(1).map((at, i) => at - starts[i]);
    expect(gaps).toHaveLength(3);
    [200, 400, 800].forEach((delay, i) => {
      expect(gaps[i]).toBeGreaterThanOrEqual(delay - 20);
      expect(gaps[i]).toBeLessThan(delay + 600);
    });
  });

  it('sends once when the same event is published twice', async () => {
    // Same job id while the first is kept: BullMQ ignores it. A new id with the same event: the mailer dedupes.
    const first = await queue.add('OrderPaid', paid('e3'), { ...options, jobId: 'e3' });
    await first.waitUntilFinished(events, 5000);
    await queue.add('OrderPaid', paid('e3'), { ...options, jobId: 'e3' });
    const again = await queue.add('OrderPaid', paid('e3'), { ...options, jobId: 'e3-again' });
    await again.waitUntilFinished(events, 5000);
    expect(await sentCount()).toBe(1);
  });
});
