import { createDataSource } from '../db/data-source.js';
import { loadEnv } from './env.js';

/** Runs pending migrations once. Locally via `npm run db:migrate`; in the scale profile as a one-off service. */
const ds = createDataSource(loadEnv().DATABASE_URL);
await ds.initialize();
try {
  const ran = await ds.runMigrations({ transaction: 'each' });
  console.log(ran.length ? `Ran ${ran.map((m) => m.name).join(', ')}` : 'No pending migrations');
} finally {
  await ds.destroy();
}
