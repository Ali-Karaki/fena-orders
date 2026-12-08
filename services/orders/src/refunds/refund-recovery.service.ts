import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { Env } from '../config/env.js';
import { addToOutbox } from '../outbox/outbox.js';
import { Periodic } from '../worker/periodic.js';

/**
 * Finds refunds whose job was lost (plan H3): an order still `refund_pending` that nothing has
 * touched for REFUND_STALE_SECONDS gets a new ProcessRefund job. The order state is the record
 * of the work, so nothing depends on Redis having kept the job.
 */
@Injectable()
export class RefundRecoveryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RefundRecoveryService.name);
  private readonly periodic: Periodic;
  private readonly staleSeconds: number;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    config: ConfigService<Env, true>,
  ) {
    this.staleSeconds = config.get('REFUND_STALE_SECONDS', { infer: true });
    this.periodic = new Periodic('RefundRecovery', config.get('REFUND_RECOVERY_INTERVAL_MS', { infer: true }), () =>
      this.requeueStale(),
    );
  }

  onApplicationBootstrap(): void {
    this.periodic.start();
  }

  onApplicationShutdown(): Promise<void> {
    return this.periodic.stop();
  }

  async requeueStale(): Promise<number> {
    return this.db.transaction(async (m) => {
      const stale: { id: string }[] = await m.query(
        `SELECT id FROM orders
         WHERE payment_status = 'refund_pending' AND updated_at < clock_timestamp() - make_interval(secs => $1)
         ORDER BY updated_at LIMIT 100 FOR UPDATE SKIP LOCKED`,
        [this.staleSeconds],
      );
      for (const { id } of stale) {
        await m.query('UPDATE orders SET updated_at = clock_timestamp() WHERE id = $1', [id]);
        await addToOutbox(m, 'job', 'ProcessRefund', { orderId: id });
      }
      if (stale.length > 0) this.logger.warn(`Re-queued ${stale.length} stale refund(s)`);
      return stale.length;
    });
  }
}
