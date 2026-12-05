import { createDataSource } from '../db/data-source.js';
import { resetAndSeed } from '../db/seed.js';
import { loadEnv } from './env.js';
import { CUSTOMERS, PRODUCTS } from './seed-data.js';

/** Resets the database to the demo data. */
const ds = createDataSource(loadEnv().DATABASE_URL);
await ds.initialize();
try {
  await resetAndSeed(ds);
  const coupons = CUSTOMERS.reduce((n, c) => n + c.coupons.length, 0);
  console.log(`Seeded ${CUSTOMERS.length} customers, ${coupons} coupons, ${PRODUCTS.length} products`);
} finally {
  await ds.destroy();
}
