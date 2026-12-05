import { Coupon } from '../customers/coupon.entity.js';
import { Customer } from '../customers/customer.entity.js';
import { createDataSource } from '../db/data-source.js';
import { Product } from '../products/product.entity.js';
import { loadEnv } from './env.js';
import { CUSTOMERS, PRODUCTS } from './seed-data.js';

/**
 * Resets the database to the demo data: every table is emptied, including orders and the
 * outbox, then customers, coupons and products are inserted. Same data on every run.
 */
const ds = createDataSource(loadEnv().DATABASE_URL);
await ds.initialize();
try {
  await ds.transaction(async (m) => {
    await m.query(`
      TRUNCATE customer_coupons, order_lines, payment_attempts, idempotency_keys, outbox,
               orders, customers, products RESTART IDENTITY CASCADE;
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
  const coupons = CUSTOMERS.reduce((n, c) => n + c.coupons.length, 0);
  console.log(`Seeded ${CUSTOMERS.length} customers, ${coupons} coupons, ${PRODUCTS.length} products`);
} finally {
  await ds.destroy();
}
