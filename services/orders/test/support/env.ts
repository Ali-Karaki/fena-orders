/** Tests use their own database on the local Postgres, so they never wipe the demo data. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://orders:orders@localhost:15432/orders_test';
