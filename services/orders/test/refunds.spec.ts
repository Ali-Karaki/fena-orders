import type { Job } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Coupon } from '../src/customers/coupon.entity.js';
import { Customer } from '../src/customers/customer.entity.js';
import { OutboxMessage } from '../src/outbox/outbox-message.entity.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { Product } from '../src/products/product.entity.js';
import { RefundRecoveryService } from '../src/refunds/refund-recovery.service.js';
import { RefundProcessor, type ProcessRefundJob } from '../src/refunds/refund.processor.js';
import { startApi, type TestApp } from './support/app.js';
import { api, pay, placeOrder } from './support/orders.js';
import { line, product } from './support/seed.js';
import { startWorker, type TestWorker } from './support/worker.js';

let t: TestApp;
let w: TestWorker;
beforeAll(async () => {
  t = await startApi();
  w = await startWorker();
});
beforeEach(async () => {
  await t.reset();
  await w.clearQueues();
});
afterAll(async () => {
  await w.close();
  await t.close();
});

const refund = (id: string) => api(t).post(`/orders/${id}/refund`).send();
const getOrder = async (id: string) => (await api(t).get(`/orders/${id}`).expect(200)).body;
const events = (name: string) => t.db.getRepository(OutboxMessage).findBy({ name });
const setRefundFail = (enabled: boolean) => api(t).put('/simulation/refund-fail').send({ enabled }).expect(200);
/** Runs the refund job as BullMQ would on the given attempt (1-based) of 5. */
const runJob = (orderId: string, attempt = 1) =>
  w.get(RefundProcessor).process({
    name: 'ProcessRefund',
    data: { orderId },
    attemptsMade: attempt - 1,
    opts: { attempts: 5 },
  } as Job<ProcessRefundJob>);

async function paidOrder(email = 'amelia@example.com', extra: object = {}) {
  const order = await placeOrder(t, { email, lines: [line('Standing Desk')], ...extra });
  await pay(t, order.id, 'succeeded').expect(200);
  return order;
}

describe('asking for a refund', () => {
  it('marks a paid order refund_pending and queues the refund in the same transaction', async () => {
    const order = await paidOrder();
    const res = await refund(order.id).expect(202);
    expect(res.body).toMatchObject({ status: 'confirmed', paymentStatus: 'refund_pending', actions: [] });

    const jobs = await events('ProcessRefund');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'job', payload: { orderId: order.id } });
    // The relay sends Orders' own jobs to its own queue, not to the event consumers.
    await w.get(OutboxRelayService).drain();
    const queued = await w.queue('orders-jobs').getJobs(['waiting']);
    expect(queued.map((j) => j.id)).toEqual([jobs[0].id]);
    expect(queued[0].opts).toMatchObject({ attempts: 5, backoff: { type: 'exponential', delay: 1000 } });
  });

  it('refuses an unpaid order, a refund already in progress, and a refund after 14 days', async () => {
    const unpaid = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    expect((await refund(unpaid.id).expect(409)).body.error.code).toBe('refund_not_allowed');

    const order = await paidOrder();
    await refund(order.id).expect(202);
    expect((await refund(order.id).expect(409)).body.error.code).toBe('refund_not_allowed');

    const old = await paidOrder('oliver@example.com');
    await t.db.query(`UPDATE orders SET paid_at = now() - interval '14 days 1 minute' WHERE id = $1`, [old.id]);
    expect((await getOrder(old.id)).actions).toEqual([]);
    expect((await refund(old.id).expect(409)).body.error.code).toBe('refund_window_passed');
  });

  it('lets only one of five simultaneous requests through', async () => {
    const order = await paidOrder();
    const results = await Promise.all(Array.from({ length: 5 }, () => refund(order.id)));
    expect(results.map((r) => r.status).sort()).toEqual([202, 409, 409, 409, 409]);
    expect(await events('ProcessRefund')).toHaveLength(1);
  });
});

describe('processing a refund', () => {
  it('refunds the order and records OrderRefunded; stock, coupon and completed count stay as they were', async () => {
    const order = await paidOrder('amelia@example.com', { couponCode: 'SOFA15' });
    const stock = (await t.db.getRepository(Product).findOneByOrFail({ id: product('Standing Desk').id })).inStock;
    const completed = (await t.db.getRepository(Customer).findOneByOrFail({ email: 'amelia@example.com' })).completedOrdersCount;
    await refund(order.id).expect(202);

    expect(await runJob(order.id)).toBe('refunded');
    expect(await getOrder(order.id)).toMatchObject({ status: 'refunded', paymentStatus: 'refunded', actions: [] });
    expect(await events('OrderRefunded')).toHaveLength(1);

    expect((await t.db.getRepository(Product).findOneByOrFail({ id: product('Standing Desk').id })).inStock).toBe(stock);
    expect((await t.db.getRepository(Coupon).findOneByOrFail({ usedByOrderId: order.id })).code).toBe('SOFA15');
    expect((await t.db.getRepository(Customer).findOneByOrFail({ email: 'amelia@example.com' })).completedOrdersCount).toBe(completed);
  });

  it('does nothing when the same job runs twice', async () => {
    const order = await paidOrder();
    await refund(order.id).expect(202);
    await Promise.all([runJob(order.id), runJob(order.id)]);
    expect(await events('OrderRefunded')).toHaveLength(1);
  });

  it('with the fail switch on: retries, then refund_failed, which can be asked for again after 14 days', async () => {
    const order = await paidOrder();
    await refund(order.id).expect(202);
    await setRefundFail(true);

    await expect(runJob(order.id, 1)).rejects.toThrow('Simulated refund provider failure');
    expect((await getOrder(order.id)).paymentStatus).toBe('refund_pending');
    await expect(runJob(order.id, 5)).rejects.toThrow('Simulated refund provider failure');
    const failed = await getOrder(order.id);
    expect(failed).toMatchObject({ status: 'confirmed', paymentStatus: 'refund_failed', actions: ['refund'] });

    await setRefundFail(false);
    await t.db.query(`UPDATE orders SET paid_at = now() - interval '30 days' WHERE id = $1`, [order.id]);
    await refund(order.id).expect(202);
    expect(await runJob(order.id)).toBe('refunded');
  });
});

describe('recovering lost refund jobs', () => {
  it('re-queues a refund left pending and untouched, once', async () => {
    const order = await paidOrder();
    await refund(order.id).expect(202);
    const recovery = w.get(RefundRecoveryService);

    expect(await recovery.requeueStale()).toBe(0); // fresh: its job may still be running
    await t.db.query(`UPDATE orders SET updated_at = now() - interval '11 minutes' WHERE id = $1`, [order.id]);
    expect(await recovery.requeueStale()).toBe(1);
    expect(await recovery.requeueStale()).toBe(0);
    expect(await events('ProcessRefund')).toHaveLength(2);
  });
});
