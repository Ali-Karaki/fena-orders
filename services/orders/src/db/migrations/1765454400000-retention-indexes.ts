import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Indexes the retention cleanup reads by, so deleting old rows never scans the whole table. */
export class RetentionIndexes1765454400000 implements MigrationInterface {
  name = 'RetentionIndexes1765454400000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE INDEX idempotency_keys_created ON idempotency_keys (created_at);
      CREATE INDEX outbox_published ON outbox (published_at) WHERE published_at IS NOT NULL;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX outbox_published;
      DROP INDEX idempotency_keys_created;
    `);
  }
}
