import type { DataSource } from 'typeorm';
import { Coupon } from '../customers/coupon.entity.js';
import { Customer } from '../customers/customer.entity.js';
import { Product } from '../products/product.entity.js';
import { CUSTOMERS, PRODUCTS } from '../scripts/seed-data.js';

/**
 * Empties every table (orders and outbox included) and inserts the demo data. Same data every time.
 * Order numbers carry on from where they were, so an order number is never reused: the
 * Notifications stub's email log and anything else outside this database stay unambiguous.
 * Tests pass `restartNumbers` to get the same numbers on every run.
 */
export async function resetAndSeed(ds: DataSource, { restartNumbers = false } = {}): Promise<void> {
  await ds.transaction(async (m) => {
    await m.query(`
      TRUNCATE customer_coupons, order_lines, payment_attempts, idempotency_keys, outbox,
               orders, customers, products ${restartNumbers ? 'RESTART IDENTITY' : 'CONTINUE IDENTITY'} CASCADE;
      UPDATE simulation_settings SET enabled = false;
    `);
    await m.insert(
      Customer,
      CUSTOMERS.map(({ coupons: _coupons, ...c }) => c),
    );
    await m.insert(
      Coupon,
      CUSTOMERS.flatMap((c) =>
        c.coupons.map((coupon) => ({ ...coupon, customerId: c.id, usedByOrderId: null, usedAt: null })),
      ),
    );
    await m.insert(Product, PRODUCTS);
  });
}
