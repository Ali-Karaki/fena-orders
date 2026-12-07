import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomInt, seededRandom } from '../src/domain/random.js';
import { ExpirySweepService } from '../src/expiry/expiry-sweep.service.js';
import { RefundProcessor, type ProcessRefundJob } from '../src/refunds/refund.processor.js';
import { CUSTOMERS, PRODUCTS } from '../src/scripts/seed-data.js';
import { startApi, type TestApp } from './support/app.js';
import { api, cancel, makeDue, pay } from './support/orders.js';
import { startWorker, type TestWorker } from './support/worker.js';

/**
 * A randomised search for races (plan J3). Each seed builds a random mix of every action
 * (place, pay ok / fail, cancel, expire, refund, process refund), fires it in concurrent
 * batches, then checks the rules that must hold whatever the interleaving. Seeds are fixed,
 * so a failure is reproducible: the message names the seed.
 */

const SEEDS = Number(process.env.RACE_SEEDS ?? 12);
const OPS = 60;
/** Contended products: little or no stock, two sell beyond it. */
const HOT = ['Rattan Lounge Chair', 'Wireless Charger', 'Teak Garden Bench', 'Made-to-order Bed Frame', 'Gift Card', 'Smart Speaker'];

let t: TestApp;
let w: TestWorker;
let sweep: ExpirySweepService;
beforeAll(async () => {
  t = await startApi();
  w = await startWorker();
  sweep = new ExpirySweepService(t.db, t.app.get(ConfigService));
});
afterAll(async () => {
  await w.close();
  await t.close();
});

type Op = () => Promise<number | null>;

async function runSeed(seed: number): Promise<void> {
  await t.reset();
  const random = seededRandom(seed);
  const pick = <T>(xs: readonly T[]): T => xs[randomInt(random, 0, xs.length - 1)];
  const orderIds: string[] = [];
  const statuses: number[] = [];

  const place: Op = async () => {
    const customer = pick(CUSTOMERS);
    const names = [...new Set(Array.from({ length: randomInt(random, 1, 3) }, () => pick(HOT)))];
    const lines = names
      .map((n) => PRODUCTS.find((p) => p.name === n)!)
      .filter((p) => (customer.orderCurrency === 'GBP' ? p.priceGbpMinor : p.priceEurMinor) !== null)
      .map((p) => ({ productId: p.id, quantity: randomInt(random, 1, 3) }));
    if (lines.length === 0) return null;
    const couponCode = random() < 0.5 && customer.coupons.length ? pick(customer.coupons).code : undefined;
    const res = await api(t)
      .post('/orders')
      .set('Idempotency-Key', `${seed}-${randomInt(random, 0, 1e9)}`)
      .send({ email: customer.email, lines, couponCode });
    if (res.status === 201) orderIds.push(res.body.id);
    return res.status;
  };
  const onOrder = (fn: (id: string) => Promise<number | null>): Op => async () =>
    orderIds.length ? fn(pick(orderIds)) : null;
  const runRefund = (id: string, attempt: number) =>
    w
      .get(RefundProcessor)
      .process({ name: 'ProcessRefund', data: { orderId: id }, attemptsMade: attempt - 1, opts: { attempts: 5 } } as Job<ProcessRefundJob>)
      .then(() => 200);

  const ops: [number, Op][] = [
    [5, place],
    [3, onOrder(async (id) => (await pay(t, id, 'succeeded')).status)],
    [2, onOrder(async (id) => (await pay(t, id, 'failed')).status)],
    [2, onOrder(async (id) => (await cancel(t, id)).status)],
    [1, onOrder(async (id) => (await makeDue(t, id), sweep.sweepOnce().then(() => 200)))],
    [2, onOrder(async (id) => (await api(t).post(`/orders/${id}/refund`).send()).status)],
    [2, onOrder((id) => runRefund(id, randomInt(random, 1, 5)))],
  ];
  const weighted = ops.flatMap(([n, op]) => Array<Op>(n).fill(op));

  for (let done = 0; done < OPS; ) {
    const batch = Array.from({ length: randomInt(random, 2, 8) }, () => pick(weighted));
    done += batch.length;
    const results = await Promise.all(batch.map((op) => op()));
    statuses.push(...results.filter((s): s is number => s !== null));
  }

  await checkInvariants(seed, statuses);
}

async function checkInvariants(seed: number, statuses: number[]): Promise<void> {
  const at = `seed ${seed}`;
  // No 500s: no deadlock, no constraint violation, no lost update surfaced as an error.
  expect(statuses.filter((s) => s >= 500), at).toEqual([]);

  // Stock: what the seed had, minus what live orders hold. Cancelled orders gave theirs back;
  // backordered units were never taken; refunds do not restock.
  const held: { product_id: string; held: number }[] = await t.db.query(`
    SELECT l.product_id, sum(l.quantity - l.backordered_quantity)::int AS held
    FROM order_lines l JOIN orders o ON o.id = l.order_id
    WHERE o.status <> 'cancelled' GROUP BY l.product_id`);
  const stock: { id: string; in_stock: number }[] = await t.db.query('SELECT id, in_stock FROM products');
  for (const p of stock) {
    const seeded = PRODUCTS.find((x) => x.id === p.id)!.inStock;
    const h = held.find((x) => x.product_id === p.id)?.held ?? 0;
    expect(p.in_stock, `${at}: stock of ${PRODUCTS.find((x) => x.id === p.id)!.name}`).toBe(seeded - h);
  }

  // A coupon is used by exactly the paid order that carried it, and by no other.
  const couponMismatch = await t.db.query(`
    SELECT o.number FROM orders o LEFT JOIN customer_coupons c ON c.id = o.coupon_id
    WHERE o.coupon_id IS NOT NULL
      AND ((o.paid_at IS NOT NULL) <> (c.used_by_order_id IS NOT DISTINCT FROM o.id))`);
  expect(couponMismatch, `${at}: coupon use`).toEqual([]);

  // Counters moved exactly once per paid order and per abandoned order.
  const counts: { email: string; completed: number; abandoned: number; c: number; a: number }[] = await t.db.query(`
    SELECT cu.email, cu.completed_orders_count AS completed, cu.abandoned_orders_count AS abandoned,
      count(o.*) FILTER (WHERE o.paid_at IS NOT NULL)::int AS c,
      count(o.*) FILTER (WHERE o.cancel_reason IN ('expired', 'customer', 'payment_failed'))::int AS a
    FROM customers cu LEFT JOIN orders o ON o.customer_id = cu.id GROUP BY cu.id`);
  for (const row of counts) {
    const seeded = CUSTOMERS.find((c) => c.email === row.email)!;
    expect(row.completed, `${at}: completed count of ${row.email}`).toBe(seeded.completedOrdersCount + row.c);
    expect(row.abandoned, `${at}: abandoned count of ${row.email}`).toBe(seeded.abandonedOrdersCount + row.a);
  }

  // One event per transition that happened, none for one that did not.
  const events = await t.db.query(`
    SELECT o.number,
      count(e.*) FILTER (WHERE e.name = 'OrderCreated')::int AS created,
      count(e.*) FILTER (WHERE e.name = 'OrderPaid')::int AS paid,
      count(e.*) FILTER (WHERE e.name = 'OrderCancelled')::int AS cancelled,
      count(e.*) FILTER (WHERE e.name = 'OrderRefunded')::int AS refunded,
      (o.paid_at IS NOT NULL)::int AS want_paid, (o.status = 'cancelled')::int AS want_cancelled,
      (o.status = 'refunded')::int AS want_refunded
    FROM orders o LEFT JOIN outbox e ON e.payload->>'orderId' = o.id::text GROUP BY o.id`);
  for (const e of events) {
    expect(
      [e.created, e.paid, e.cancelled, e.refunded],
      `${at}: events of order #${e.number}`,
    ).toEqual([1, e.want_paid, e.want_cancelled, e.want_refunded]);
  }

  // Failed attempts recorded match the counter, and the 3rd always cancelled the order.
  const attempts = await t.db.query(`
    SELECT o.number FROM orders o
    WHERE o.failed_payment_count <> (SELECT count(*) FROM payment_attempts a WHERE a.order_id = o.id AND a.outcome = 'failed')
       OR (o.failed_payment_count = 3 AND o.cancel_reason IS DISTINCT FROM 'payment_failed')`);
  expect(attempts, `${at}: payment attempts`).toEqual([]);
}

describe('random concurrent actions', () => {
  it(`keep every invariant over ${SEEDS} seeds of ${OPS} actions`, async () => {
    for (let seed = 1; seed <= SEEDS; seed++) await runSeed(seed);
  }, 300_000);
});
