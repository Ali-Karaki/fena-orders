import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Coupon } from '../src/customers/coupon.entity.js';
import { Customer } from '../src/customers/customer.entity.js';
import { ExpirySweepService } from '../src/expiry/expiry-sweep.service.js';
import { OutboxMessage } from '../src/outbox/outbox-message.entity.js';
import { Product } from '../src/products/product.entity.js';
import { startApi, type TestApp } from './support/app.js';
import { api, cancel, makeDue, pay, placeOrder } from './support/orders.js';
import { line, product } from './support/seed.js';

let t: TestApp;
let sweep: ExpirySweepService;
beforeAll(async () => {
  t = await startApi();
  // The worker's sweep, driven by hand instead of on its timer.
  sweep = new ExpirySweepService(t.db, t.app.get(ConfigService));
});
beforeEach(() => t.reset());
afterAll(() => t.close());

const stockOf = async (name: string) =>
  (await t.db.getRepository(Product).findOneByOrFail({ id: product(name).id })).inStock;
const customerRow = (email: string) => t.db.getRepository(Customer).findOneByOrFail({ email });
const events = (name: string) => t.db.getRepository(OutboxMessage).findBy({ name });

describe('paying', () => {
  it('confirms the order, uses the coupon, counts a completed order and records OrderPaid', async () => {
    const before = await customerRow('amelia@example.com');
    const order = await placeOrder(t, { email: 'amelia@example.com', lines: [line('Linen Sofa')], couponCode: 'SOFA15' });

    const res = await pay(t, order.id, 'succeeded').expect(200);
    expect(res.body).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', actions: ['refund'] });
    expect(res.body.paidAt).not.toBeNull();

    const coupon = await t.db.getRepository(Coupon).findOneByOrFail({ customerId: before.id, code: 'SOFA15' });
    expect(coupon.usedByOrderId).toBe(order.id);
    expect((await customerRow('amelia@example.com')).completedOrdersCount).toBe(before.completedOrdersCount + 1);
    expect(await events('OrderPaid')).toHaveLength(1);
  });

  it('keeps the order payable after one or two failures, and cancels it on the third', async () => {
    const before = await stockOf('Teak Garden Bench');
    const abandoned = (await customerRow('oliver@example.com')).abandonedOrdersCount;
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Teak Garden Bench', 5)] });
    expect(await stockOf('Teak Garden Bench')).toBe(0); // 3 taken, 2 backordered

    const first = await pay(t, order.id, 'failed').expect(200);
    expect(first.body).toMatchObject({ status: 'pending_payment', paymentStatus: 'failed', paymentAttemptsLeft: 2 });
    const second = await pay(t, order.id, 'failed').expect(200);
    expect(second.body).toMatchObject({ paymentAttemptsLeft: 1, actions: ['pay', 'cancel'] });
    const third = await pay(t, order.id, 'failed').expect(200);
    expect(third.body).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'failed',
      cancelReason: 'payment_failed',
      failedPaymentCount: 3,
      actions: [],
    });
    expect(third.body.paymentAttempts).toHaveLength(3);

    // Only the 3 reserved units go back; the backordered 2 were never taken.
    expect(await stockOf('Teak Garden Bench')).toBe(before);
    expect((await customerRow('oliver@example.com')).abandonedOrdersCount).toBe(abandoned + 1);
    const cancelled = await events('OrderCancelled');
    expect(cancelled.map((e) => (e.payload as { reason: string }).reason)).toEqual(['payment_failed']);
  });

  it('refuses to pay an order that is already paid', async () => {
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    await pay(t, order.id, 'succeeded').expect(200);
    const res = await pay(t, order.id, 'succeeded').expect(409);
    expect(res.body.error.code).toBe('order_not_payable');
  });

  it('replays a repeated payment key instead of paying again', async () => {
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    await pay(t, order.id, 'failed', 'attempt-1').expect(200);
    const again = await pay(t, order.id, 'failed', 'attempt-1').expect(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.failedPaymentCount).toBe(1);
  });

  it('refuses payment once the window has passed and expires the order on the spot', async () => {
    const before = await stockOf('Walnut Bookcase');
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Walnut Bookcase')] });
    await makeDue(t, order.id);

    const res = await pay(t, order.id, 'succeeded').expect(409);
    expect(res.body.error.code).toBe('order_expired');
    expect(res.body.error.details.order).toMatchObject({ status: 'cancelled', paymentStatus: 'expired', cancelReason: 'expired' });
    expect(await stockOf('Walnut Bookcase')).toBe(before);
  });
});

describe('the payment deadline', () => {
  it('refuses a payment that started before the deadline but waited for the order lock past it', async () => {
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    await t.db.query(`UPDATE orders SET expires_at = clock_timestamp() + interval '1 second' WHERE id = $1`, [order.id]);

    // Another transaction holds the order row (as a slow cancel would) until past the deadline.
    const holder = t.db.createQueryRunner();
    await holder.connect();
    await holder.startTransaction();
    await holder.query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [order.id]);
    const paying = pay(t, order.id, 'succeeded').then((r) => r); // .then() sends it now
    await new Promise((r) => setTimeout(r, 2000));
    await holder.rollbackTransaction();
    await holder.release();

    const res = await paying;
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('order_expired');
  });
});

describe('a payment whose reply never reaches the client', () => {
  it('is committed anyway, and the retry with the same key gets the same answer without paying twice', async () => {
    const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    const holder = t.db.createQueryRunner();
    await holder.connect();
    await holder.startTransaction();
    await holder.query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [order.id]);

    // The client gives up after 300 ms, while the payment is still waiting for the order lock.
    const send = () => api(t).post(`/orders/${order.id}/payments`).set('Idempotency-Key', 'lost-reply').send({ outcome: 'succeeded' });
    await expect(send().timeout(300)).rejects.toThrow(/timeout/i);
    await holder.rollbackTransaction();
    await holder.release();

    // The server carries on and commits.
    let status = '';
    for (let i = 0; i < 50 && status !== 'confirmed'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      [{ status }] = await t.db.query('SELECT status FROM orders WHERE id = $1', [order.id]);
    }
    expect(status).toBe('confirmed');

    const retry = await send();
    expect(retry.status).toBe(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.body.status).toBe('confirmed');
    const attempts = await t.db.query('SELECT 1 FROM payment_attempts WHERE order_id = $1', [order.id]);
    expect(attempts).toHaveLength(1);
  });
});

describe('a coupon on two unpaid orders (plan E7)', () => {
  it('lets the first payment use it and cancels the second order without counting it as abandoned', async () => {
    const before = await customerRow('amelia@example.com');
    const stock = await stockOf('Standing Desk');
    const first = await placeOrder(t, { email: 'amelia@example.com', lines: [line('Linen Sofa')], couponCode: 'WELCOME10' });
    const second = await placeOrder(t, { email: 'amelia@example.com', lines: [line('Standing Desk')], couponCode: 'WELCOME10' });

    await pay(t, first.id, 'succeeded').expect(200);
    const res = await pay(t, second.id, 'succeeded').expect(409);
    expect(res.body.error).toMatchObject({ code: 'coupon_used', details: { usedOnOrderNumber: 1001 } });
    expect(res.body.error.details.order).toMatchObject({
      status: 'cancelled',
      paymentStatus: 'cancelled',
      cancelReason: 'coupon_used',
      failedPaymentCount: 0,
    });
    expect(await stockOf('Standing Desk')).toBe(stock);
    const after = await customerRow('amelia@example.com');
    expect(after.abandonedOrdersCount).toBe(before.abandonedOrdersCount);
  });

  it('lets exactly one of two simultaneous payments use the coupon', async () => {
    const a = await placeOrder(t, { email: 'amelia@example.com', lines: [line('Wool Throw')], couponCode: 'WELCOME10' });
    const b = await placeOrder(t, { email: 'amelia@example.com', lines: [line('Gift Card')], couponCode: 'WELCOME10' });
    const results = await Promise.all([pay(t, a.id, 'succeeded'), pay(t, b.id, 'succeeded')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe('cancelling', () => {
  it('cancels an unpaid order, returns its stock and counts it as abandoned', async () => {
    const before = await stockOf('Oak Dining Table');
    const abandoned = (await customerRow('isla@example.com')).abandonedOrdersCount;
    const order = await placeOrder(t, { email: 'isla@example.com', lines: [line('Oak Dining Table', 2)] });

    const res = await cancel(t, order.id).expect(200);
    expect(res.body).toMatchObject({ status: 'cancelled', paymentStatus: 'cancelled', cancelReason: 'customer' });
    expect(await stockOf('Oak Dining Table')).toBe(before);
    expect((await customerRow('isla@example.com')).abandonedOrdersCount).toBe(abandoned + 1);
  });

  it('refuses to cancel a paid order', async () => {
    const order = await placeOrder(t, { email: 'isla@example.com', lines: [line('Gift Card')] });
    await pay(t, order.id, 'succeeded').expect(200);
    const res = await cancel(t, order.id).expect(409);
    expect(res.body.error.code).toBe('order_not_cancellable');
  });
});

describe('expiry', () => {
  it('the sweep expires due orders only, and returns their stock', async () => {
    const before = await stockOf('Accent Armchair');
    const due = await placeOrder(t, { email: 'isla@example.com', lines: [line('Accent Armchair', 3)] });
    const fresh = await placeOrder(t, { email: 'isla@example.com', lines: [line('Accent Armchair')] });
    await makeDue(t, due.id);

    expect(await sweep.sweepOnce()).toBe(1);
    const { body } = await api(t).get(`/orders/${due.id}`).expect(200);
    expect(body).toMatchObject({ status: 'cancelled', paymentStatus: 'expired', cancelReason: 'expired' });
    const { body: other } = await api(t).get(`/orders/${fresh.id}`).expect(200);
    expect(other.status).toBe('pending_payment');
    expect(await stockOf('Accent Armchair')).toBe(before - 1);
    expect(await sweep.sweepOnce()).toBe(0);
  });

  it('two sweeps at once expire each order once', async () => {
    const orders = await Promise.all(
      Array.from({ length: 6 }, () => placeOrder(t, { email: 'harry@example.com', lines: [line('Wool Throw')] })),
    );
    for (const o of orders) await makeDue(t, o.id);
    const counts = await Promise.all([sweep.sweepOnce(), sweep.sweepOnce(), sweep.sweepOnce()]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(6);
    expect(await events('OrderCancelled')).toHaveLength(6);
  });
});

describe('races on one order: exactly one action wins', () => {
  it('pay, cancel and the sweep at the same moment, 15 times', async () => {
    for (let i = 0; i < 15; i++) {
      await t.reset();
      const before = await stockOf('Smart Speaker');
      const order = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Smart Speaker', 2)] });
      if (i % 3 === 0) await makeDue(t, order.id);

      const [paid, cancelled] = await Promise.all([pay(t, order.id, 'succeeded'), cancel(t, order.id), sweep.sweepOnce()]);
      const winners = [paid.status === 200, cancelled.status === 200].filter(Boolean).length;
      const final = (await api(t).get(`/orders/${order.id}`)).body;

      if (final.status === 'confirmed') {
        expect(winners, `run ${i}`).toBe(1);
        expect(paid.status).toBe(200);
        expect(await stockOf('Smart Speaker')).toBe(before - 2);
      } else {
        expect(final.status, `run ${i}`).toBe('cancelled');
        expect(paid.status).toBe(409);
        expect(await stockOf('Smart Speaker'), `stock returned once, run ${i}`).toBe(before);
        expect(await events('OrderCancelled')).toHaveLength(1);
      }
    }
  });
});
