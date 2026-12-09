import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Product } from '../src/products/product.entity.js';
import { startApi, type TestApp } from './support/app.js';
import { line, product } from './support/seed.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApi();
  await t.reset();
});
afterAll(() => t.close());

const quote = (body: object) => request(t.app.getHttpServer()).post('/orders/quote').send(body);

describe('POST /orders/quote', () => {
  it('prices in the customer currency with their country VAT and a category coupon', async () => {
    const table = product('Oak Dining Table').priceGbpMinor!;
    const candle = product('Scented Candle').priceGbpMinor!;
    const res = await quote({
      email: 'amelia@example.com',
      lines: [line('Oak Dining Table', 2), line('Scented Candle')],
      couponCode: 'sofa15',
    }).expect(200);

    const tableDiscount = Math.floor((2 * table * 15 * 2 + 100) / 200);
    expect(res.body).toMatchObject({ currency: 'GBP', deliveryCountry: 'GB', vatRatePercent: 20, paymentWindowSeconds: 600 });
    expect(res.body.coupon).toEqual({ code: 'SOFA15', discountPercentage: 15, category: 'furniture' });
    expect(res.body.lines.map((l: { discountMinor: number }) => l.discountMinor)).toEqual([tableDiscount, 0]);
    expect(res.body.netMinor).toBe(2 * table + candle);
    expect(res.body.totalMinor).toBe(res.body.netMinor - res.body.discountMinor + res.body.vatMinor);
  });

  it('uses Irish VAT for an Irish customer paying in pounds', async () => {
    const res = await quote({ email: 'niamh@example.ie', lines: [line('Wool Throw')] }).expect(200);
    expect(res.body).toMatchObject({ currency: 'GBP', deliveryCountry: 'IE', vatRatePercent: 23 });
  });

  it('marks units beyond stock as backordered when the product allows it', async () => {
    const res = await quote({ email: 'amelia@example.com', lines: [line('Teak Garden Bench', 5)] }).expect(200);
    expect(res.body.lines[0]).toMatchObject({ quantity: 5, backorderedQuantity: 2 });
  });

  it('does not reserve stock', async () => {
    await quote({ email: 'amelia@example.com', lines: [line('Rattan Lounge Chair', 2)] }).expect(200);
    const chair = await t.db.getRepository(Product).findOneByOrFail({ id: product('Rattan Lounge Chair').id });
    expect(chair.inStock).toBe(2);
  });

  it('refuses an order whose amounts would not fit the money columns, instead of failing', async () => {
    await t.db.getRepository(Product).update({ id: product('Linen Sofa').id }, { priceGbpMinor: 30_000_000, inStock: 99 });
    try {
      const res = await quote({ email: 'oliver@example.com', lines: [line('Linen Sofa', 99)] }).expect(422);
      expect(res.body.error.code).toBe('order_too_large');
    } finally {
      await t.reset();
    }
  });

  it.each([
    ['an unknown email', { email: 'nobody@example.com', lines: [line('Wool Throw')] }, 404, 'customer_not_found'],
    ['a sold-out product', { email: 'amelia@example.com', lines: [line('Marble Coffee Table')] }, 409, 'out_of_stock'],
    ['more than is in stock', { email: 'amelia@example.com', lines: [line('Rattan Lounge Chair', 3)] }, 409, 'out_of_stock'],
    ['a product not sold in GBP', { email: 'amelia@example.com', lines: [line('Euro-plug Desk Lamp')] }, 422, 'product_not_sold_in_currency'],
    ['a product not sold in EUR', { email: 'aoife@example.ie', lines: [line('Chesterfield Footstool')] }, 422, 'product_not_sold_in_currency'],
    ['another customer’s coupon', { email: 'amelia@example.com', lines: [line('Wool Throw')], couponCode: 'VIP50' }, 422, 'coupon_not_found'],
    ['an expired coupon', { email: 'amelia@example.com', lines: [line('Wool Throw')], couponCode: 'SPRING25' }, 422, 'coupon_expired'],
    ['a category coupon with no line in its category', { email: 'amelia@example.com', lines: [line('Oak Dining Table')], couponCode: 'TECH20' }, 422, 'coupon_not_applicable'],
    ['the same product twice', { email: 'amelia@example.com', lines: [line('Wool Throw'), line('Wool Throw')] }, 422, 'duplicate_product'],
    ['a quantity over 99', { email: 'amelia@example.com', lines: [line('Wool Throw', 100)] }, 400, 'invalid_request'],
    ['no lines', { email: 'amelia@example.com', lines: [] }, 400, 'invalid_request'],
  ])('refuses %s', async (_name, body, status, code) => {
    const res = await quote(body).expect(status);
    expect(res.body.error.code).toBe(code);
  });
});
