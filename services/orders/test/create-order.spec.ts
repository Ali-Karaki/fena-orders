import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Coupon } from '../src/customers/coupon.entity.js';
import { Order } from '../src/orders/order.entity.js';
import { OutboxMessage } from '../src/outbox/outbox-message.entity.js';
import { Product } from '../src/products/product.entity.js';
import { startApi, type TestApp } from './support/app.js';
import { line, product } from './support/seed.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApi();
});
beforeEach(() => t.reset());
afterAll(() => t.close());

const http = () => request(t.app.getHttpServer());
const place = (body: object, key: string | null = randomUUID()) => {
  const req = http().post('/orders').send(body);
  return key === null ? req : req.set('Idempotency-Key', key);
};
const stockOf = async (name: string) =>
  (await t.db.getRepository(Product).findOneByOrFail({ id: product(name).id })).inStock;

describe('POST /orders', () => {
  it('places an order: pending payment, stock taken, OrderCreated in the outbox', async () => {
    const before = await stockOf('Walnut Bookcase');
    const res = await place({ email: 'oliver@example.com', lines: [line('Walnut Bookcase', 2)] }).expect(201);

    expect(res.body).toMatchObject({
      status: 'pending_payment',
      paymentStatus: 'pending',
      currency: 'GBP',
      actions: ['pay', 'cancel'],
      paymentAttemptsLeft: 3,
      number: 1001,
    });
    const minutes = (Date.parse(res.body.expiresAt) - Date.parse(res.body.createdAt)) / 60_000;
    expect(minutes).toBeCloseTo(10, 5);
    expect(await stockOf('Walnut Bookcase')).toBe(before - 2);

    const outbox = await t.db.getRepository(OutboxMessage).findBy({ name: 'OrderCreated' });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ kind: 'event', publishedAt: null, payload: { orderId: res.body.id } });
  });

  it('takes what stock there is and backorders the rest when the product allows it', async () => {
    const res = await place({ email: 'oliver@example.com', lines: [line('Teak Garden Bench', 5)] }).expect(201);
    expect(res.body.lines[0]).toMatchObject({ quantity: 5, backorderedQuantity: 2 });
    expect(await stockOf('Teak Garden Bench')).toBe(0);
  });

  it('does not use the coupon up until payment', async () => {
    await place({ email: 'amelia@example.com', lines: [line('Linen Sofa')], couponCode: 'SOFA15' }).expect(201);
    const coupon = await t.db.getRepository(Coupon).findOneByOrFail({ code: 'SOFA15', customer: { email: 'amelia@example.com' } });
    expect(coupon.usedByOrderId).toBeNull();
  });

  it('keeps the prices it was created with when the catalogue changes', async () => {
    const res = await place({ email: 'oliver@example.com', lines: [line('Smart Speaker')] }).expect(201);
    await t.db.getRepository(Product).update({ id: product('Smart Speaker').id }, { priceGbpMinor: 1 });
    const again = await http().get(`/orders/${res.body.id}`).expect(200);
    expect(again.body.lines[0].unitPriceMinor).toBe(product('Smart Speaker').priceGbpMinor);
    expect(again.body.totalMinor).toBe(res.body.totalMinor);
  });

  it('saves nothing when a rule fails', async () => {
    const before = await stockOf('Oak Dining Table');
    await place({ email: 'amelia@example.com', lines: [line('Oak Dining Table'), line('Marble Coffee Table')] }).expect(409);
    expect(await stockOf('Oak Dining Table')).toBe(before);
    expect(await t.db.getRepository(Order).count()).toBe(0);
  });
});

describe('Idempotency-Key on POST /orders', () => {
  const body = { email: 'oliver@example.com', lines: [line('Mechanical Keyboard')] };

  it('is required', async () => {
    const res = await place(body, null).expect(422);
    expect(res.body.error.code).toBe('idempotency_key_required');
  });

  it('returns the first order for a repeated key, and takes stock once', async () => {
    const before = await stockOf('Mechanical Keyboard');
    const first = await place(body, 'key-1').expect(201);
    const second = await place(body, 'key-1').expect(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.id).toBe(first.body.id);
    expect(await t.db.getRepository(Order).count()).toBe(1);
    expect(await stockOf('Mechanical Keyboard')).toBe(before - 1);
  });

  it('refuses the same key with a different body', async () => {
    await place(body, 'key-2').expect(201);
    const res = await place({ ...body, lines: [line('Mechanical Keyboard', 2)] }, 'key-2').expect(422);
    expect(res.body.error.code).toBe('idempotency_key_reused');
  });

  it('creates one order when the same key arrives ten times at once', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => place(body, 'key-3')));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await t.db.getRepository(Order).count()).toBe(1);
  });

  it('lets a failed request be retried with the same key', async () => {
    await place({ email: 'oliver@example.com', lines: [line('Wireless Charger', 2)] }, 'key-4').expect(409);
    await place({ email: 'oliver@example.com', lines: [line('Wireless Charger', 2)] }, 'key-4').expect(409);
  });
});

describe('concurrent orders', () => {
  it('never sells more than is in stock', async () => {
    // 2 chairs, 6 customers each trying to buy one at the same moment.
    const emails = ['amelia', 'oliver', 'isla', 'harry', 'aoife', 'cian'].map((n) => `${n}@example.${['aoife', 'cian'].includes(n) ? 'ie' : 'com'}`);
    const results = await Promise.all(emails.map((email) => place({ email, lines: [line('Rattan Lounge Chair')] })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 409, 409, 409, 409]);
    expect(await stockOf('Rattan Lounge Chair')).toBe(0);
  });

  it('does not deadlock when two baskets list the same products in opposite order', async () => {
    const a = [line('Oak Dining Table'), line('Linen Sofa')];
    const b = [line('Linen Sofa'), line('Oak Dining Table')];
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => place({ email: i % 2 ? 'amelia@example.com' : 'oliver@example.com', lines: i % 2 ? a : b })),
    );
    expect(results.map((r) => r.status)).toEqual(Array(12).fill(201));
  });
});

describe('GET /orders', () => {
  it("lists only that customer's orders, newest first", async () => {
    const first = await place({ email: 'oliver@example.com', lines: [line('Gift Card')] }).expect(201);
    const second = await place({ email: 'oliver@example.com', lines: [line('Wool Throw')] }).expect(201);
    await place({ email: 'isla@example.com', lines: [line('Wool Throw')] }).expect(201);

    const res = await http().get('/orders?email=oliver@example.com').expect(200);
    expect(res.body.map((o: { id: string }) => o.id)).toEqual([second.body.id, first.body.id]);
  });

  it('returns 404 for an unknown order', async () => {
    const res = await http().get(`/orders/${randomUUID()}`).expect(404);
    expect(res.body.error.code).toBe('order_not_found');
  });
});
