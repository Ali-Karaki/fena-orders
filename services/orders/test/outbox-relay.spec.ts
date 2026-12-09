import { getQueueToken } from '@nestjs/bullmq';
import { IsNull } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OutboxMessage } from '../src/outbox/outbox-message.entity.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { startApi, type TestApp } from './support/app.js';
import { pay, placeOrder } from './support/orders.js';
import { line } from './support/seed.js';
import { startWorker, type TestWorker } from './support/worker.js';

let t: TestApp;
let w: TestWorker;
let relay: OutboxRelayService;
beforeAll(async () => {
  t = await startApi();
  w = await startWorker();
  relay = w.get(OutboxRelayService);
});
beforeEach(async () => {
  await t.reset();
  await w.clearQueues();
});
afterAll(async () => {
  await w.close();
  await t.close();
});

const unsent = () => t.db.getRepository(OutboxMessage).countBy({ publishedAt: IsNull() });

describe('outbox relay', () => {
  it('publishes each committed event once, with the outbox row id as the job id', async () => {
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    await pay(t, order.id, 'succeeded').expect(200);

    expect(await relay.drain()).toBe(2);
    expect(await unsent()).toBe(0);
    const rows = await t.db.getRepository(OutboxMessage).find({ order: { createdAt: 'ASC' } });
    const jobs = await w.queue('notifications').getJobs(['waiting']);
    expect(jobs.map((j) => j.id).sort()).toEqual(rows.map((r) => r.id).sort());
    const paid = jobs.find((j) => j.name === 'OrderPaid')!;
    expect(paid.data).toMatchObject({ eventId: paid.id, name: 'OrderPaid', payload: { orderId: order.id } });
    expect(paid.data.payload.order).toMatchObject({ status: 'confirmed', lines: [{ productName: 'Gift Card' }] });
    // The retry policy a consumer gets (brief: 8 tries, exponential from 1 s, failures kept as dead letters).
    expect(paid.opts).toMatchObject({ attempts: 8, backoff: { type: 'exponential', delay: 1000 }, removeOnFail: false });

    expect(await relay.drain()).toBe(0);
  });

  it('never publishes a row twice when several relays run at once', async () => {
    await Promise.all(
      Array.from({ length: 30 }, () => placeOrder(t, { email: 'harry@example.com', lines: [line('Wool Throw')] })),
    );
    const counts = await Promise.all([relay.publishBatch(7), relay.publishBatch(7), relay.drain(5), relay.drain(5)]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(30);
    expect(await w.queue('notifications').getJobCountByTypes('waiting')).toBe(30);
  });

  it('keeps rows unsent while Redis is unreachable, and sends them once it is back', async () => {
    const broken = await startWorker({
      token: getQueueToken('notifications'),
      value: { add: () => Promise.reject(new Error('connect ECONNREFUSED')) },
    });
    try {
      await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
      await expect(broken.get(OutboxRelayService).drain()).rejects.toThrow('ECONNREFUSED');
      expect(await unsent()).toBe(1);
    } finally {
      await broken.close();
    }
    expect(await relay.drain()).toBe(1);
    expect(await unsent()).toBe(0);
  });
});
