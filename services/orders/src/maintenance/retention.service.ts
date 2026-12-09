import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { Periodic } from '../worker/periodic.js';

/** How long a stored answer is replayed for a retried request: a client retries within minutes. */
export const IDEMPOTENCY_KEY_HOURS = 24;
/** How long a published outbox row is kept: a week of history for debugging. Unsent rows are never deleted. */
export const PUBLISHED_OUTBOX_DAYS = 7;
const BATCH = 1000;
const INTERVAL_MS = 60 * 60 * 1000;

/**
 * Deletes rows that are only needed for a while, so the idempotency and outbox tables stop
 * growing: keys older than a day and outbox rows published more than a week ago. Small batches,
 * skipping rows another worker holds, so it never blocks orders and several workers can run it.
 */
@Injectable()
export class RetentionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionService.name);
  private readonly periodic = new Periodic('Retention', INTERVAL_MS, () => this.cleanOnce());

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  onApplicationBootstrap(): void {
    this.periodic.start();
  }

  onApplicationShutdown(): Promise<void> {
    return this.periodic.stop();
  }

  /** Deletes everything past its retention, batch by batch. Returns the counts. */
  async cleanOnce(): Promise<{ idempotencyKeys: number; outbox: number }> {
    const idempotencyKeys = await this.deleteAll(
      `DELETE FROM idempotency_keys k USING (
         SELECT scope, key FROM idempotency_keys
         WHERE created_at < clock_timestamp() - make_interval(hours => ${IDEMPOTENCY_KEY_HOURS})
         LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
       ) old WHERE k.scope = old.scope AND k.key = old.key`,
    );
    const outbox = await this.deleteAll(
      `DELETE FROM outbox WHERE id IN (
         SELECT id FROM outbox
         WHERE published_at < clock_timestamp() - make_interval(days => ${PUBLISHED_OUTBOX_DAYS})
         LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
       )`,
    );
    if (idempotencyKeys + outbox > 0) {
      this.logger.log(`Deleted ${idempotencyKeys} old idempotency key(s) and ${outbox} published outbox row(s)`);
    }
    return { idempotencyKeys, outbox };
  }

  private async deleteAll(sql: string): Promise<number> {
    let total = 0;
    for (;;) {
      const [, deleted]: [unknown, number] = await this.db.query(sql);
      total += deleted;
      if (deleted < BATCH) return total;
    }
  }
}
