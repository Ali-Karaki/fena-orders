import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RetentionService } from '../src/maintenance/retention.service.js';
import { OutboxRelayService } from '../src/outbox/outbox-relay.service.js';
import { startApi, type TestApp } from './support/app.js';
import { pay, placeOrder } from './support/orders.js';
import { line } from './support/seed.js';
import { startWorker, type TestWorker } from './support/worker.js';

let t: TestApp;
let w: TestWorker;
beforeAll(async () => {
  t = await startApi();
  w = await startWorker();
});
beforeEach(async () => {
  await t.reset();
  await w.clearQueues();
});
afterAll(async () => {
  await w.close();
  await t.close();
});

const count = async (table: string) => (await t.db.query(`SELECT count(*)::int AS n FROM ${table}`))[0].n as number;

describe('retention cleanup', () => {
  it('deletes idempotency keys older than a day and outbox rows published more than a week ago, nothing else', async () => {
    const old = await placeOrder(t, { email: 'oliver@example.com', lines: [line('Gift Card')] });
    await pay(t, old.id, 'succeeded').expect(200);
    await w.get(OutboxRelayService).drain();
    // Age everything so far: two keys (place, pay) and two published rows (created, paid).
    await t.db.query(`UPDATE idempotency_keys SET created_at = clock_timestamp() - interval '25 hours'`);
    await t.db.query(`UPDATE outbox SET created_at = clock_timestamp() - interval '8 days', published_at = clock_timestamp() - interval '8 days'`);
    // An old row never published must stay, whatever its age.
    await t.db.query(`UPDATE outbox SET published_at = NULL WHERE name = 'OrderPaid'`);

    // Recent activity stays.
    await placeOrder(t, { email: 'isla@example.com', lines: [line('Wool Throw')] });

    expect(await w.get(RetentionService).cleanOnce()).toEqual({ idempotencyKeys: 2, outbox: 1 });
    expect(await count('idempotency_keys')).toBe(1);
    const left: { name: string; published: boolean }[] = await t.db.query(
      'SELECT name, published_at IS NOT NULL AS published FROM outbox ORDER BY created_at',
    );
    expect(left).toEqual([
      { name: 'OrderPaid', published: false },
      { name: 'OrderCreated', published: false },
    ]);
    // Orders themselves are never touched.
    expect(await count('orders')).toBe(2);
    expect(await w.get(RetentionService).cleanOnce()).toEqual({ idempotencyKeys: 0, outbox: 0 });
  });
});
