import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { Env } from '../config/env.js';
import { expireIfDue, lockOrder } from '../orders/order-transitions.js';
import { Periodic } from '../worker/periodic.js';

/**
 * Expires unpaid orders whose 10 minutes have passed (brief 7.2). A periodic sweep of
 * Postgres in every worker (plan H1, H7): it needs no browser and no queue, so it keeps
 * working while Redis is down. Each order is expired in its own transaction, and rows
 * another worker is already handling are skipped.
 */
@Injectable()
export class ExpirySweepService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ExpirySweepService.name);
  private readonly periodic: Periodic;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    config: ConfigService<Env, true>,
  ) {
    this.periodic = new Periodic('ExpirySweep', config.get('EXPIRY_SWEEP_INTERVAL_MS', { infer: true }), () =>
      this.sweepOnce(),
    );
  }

  onApplicationBootstrap(): void {
    this.periodic.start();
  }

  onApplicationShutdown(): Promise<void> {
    return this.periodic.stop();
  }

  /** Expires up to `limit` due orders; returns how many this call expired. */
  async sweepOnce(limit = 100): Promise<number> {
    const due: { id: string }[] = await this.db.query(
      `SELECT id FROM orders WHERE status = 'pending_payment' AND expires_at <= clock_timestamp()
       ORDER BY expires_at LIMIT $1`,
      [limit],
    );
    let expired = 0;
    for (const { id } of due) {
      const done = await this.db.transaction(async (m) => {
        const free: unknown[] = await m.query(
          `SELECT id FROM orders WHERE id = $1 AND status = 'pending_payment' FOR UPDATE SKIP LOCKED`,
          [id],
        );
        if (free.length === 0) return false;
        return expireIfDue(m, await lockOrder(m, id));
      });
      if (done) expired++;
    }
    if (expired > 0) this.logger.log(`Expired ${expired} unpaid order(s)`);
    return expired;
  }
}
