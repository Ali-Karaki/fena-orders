import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type TestApp } from './support/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApi();
  await t.reset();
});
afterAll(() => t.close());

describe('GET /products', () => {
  it('lists only products priced in the chosen currency', async () => {
    const gbp = await request(t.app.getHttpServer()).get('/products?currency=GBP').expect(200);
    const eur = await request(t.app.getHttpServer()).get('/products?currency=EUR').expect(200);
    const names = (r: request.Response) => r.body.map((p: { name: string }) => p.name);

    expect(names(gbp)).toContain('Chesterfield Footstool'); // GBP only
    expect(names(gbp)).not.toContain('Euro-plug Desk Lamp'); // EUR only
    expect(names(eur)).toContain('Euro-plug Desk Lamp');
    expect(names(eur)).not.toContain('Chesterfield Footstool');
    // No price at all: hidden everywhere.
    expect(names(gbp)).not.toContain('Prototype Lamp');
    expect(names(eur)).not.toContain('Prototype Lamp');
  });

  it('says whether each product can be ordered', async () => {
    const res = await request(t.app.getHttpServer()).get('/products?currency=GBP').expect(200);
    const byName = Object.fromEntries(res.body.map((p: { name: string }) => [p.name, p]));
    expect(byName['Marble Coffee Table'].availability).toBe('sold_out');
    expect(byName['Made-to-order Bed Frame'].availability).toBe('backorder');
    expect(byName['Rattan Lounge Chair'].availability).toBe('low_stock');
    expect(byName['Oak Dining Table']).toMatchObject({ currency: 'GBP', priceMinor: expect.any(Number) });
  });

  it('rejects an unknown currency', async () => {
    const res = await request(t.app.getHttpServer()).get('/products?currency=USD').expect(400);
    expect(res.body.error.code).toBe('invalid_request');
  });
});

describe('GET /customers/lookup', () => {
  it('finds a customer by email, ignoring case, with their coupons', async () => {
    const res = await request(t.app.getHttpServer()).get('/customers/lookup?email=Amelia@Example.com').expect(200);
    expect(res.body).toMatchObject({ email: 'amelia@example.com', deliveryCountry: 'GB', orderCurrency: 'GBP' });
    const codes = res.body.coupons.map((c: { code: string; usable: boolean }) => `${c.code}:${c.usable}`);
    expect(codes).toEqual(['DESK30:false', 'SOFA15:true', 'SPRING25:false', 'TECH20:true', 'WELCOME10:true']);
  });

  it('returns 404 for an unknown email, so no order can be placed', async () => {
    const res = await request(t.app.getHttpServer()).get('/customers/lookup?email=nobody@example.com').expect(404);
    expect(res.body.error.code).toBe('customer_not_found');
  });
});
