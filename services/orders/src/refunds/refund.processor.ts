import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Job } from 'bullmq';
import type { DataSource } from 'typeorm';
import { eventPayload, loadOrderView } from '../orders/order-loading.js';
import { lockOrder } from '../orders/order-transitions.js';
import { addToOutbox } from '../outbox/outbox.js';
import { ORDERS_JOBS_QUEUE } from '../queue/queues.js';
import { isSwitchOn } from '../simulation/simulation.service.js';

export interface ProcessRefundJob {
  orderId: string;
}

export type RefundResult = 'refunded' | 'not_pending';

/**
 * Carries out a requested refund against the simulated provider, with BullMQ's retries.
 * Safe to run twice: it acts only on an order still `refund_pending`, under the row lock.
 * After the last failed attempt the order becomes `refund_failed`, which can be retried.
 */
@Processor(ORDERS_JOBS_QUEUE, { concurrency: 5 })
export class RefundProcessor extends WorkerHost {
  private readonly logger = new Logger(RefundProcessor.name);

  constructor(@InjectDataSource() private readonly db: DataSource) {
    super();
  }

  async process(job: Job<ProcessRefundJob>): Promise<RefundResult> {
    if (job.name !== 'ProcessRefund') throw new Error(`Unknown job ${job.name}`);
    const { orderId } = job.data;
    const attempt = job.attemptsMade + 1;
    const lastAttempt = attempt >= (job.opts.attempts ?? 1);

    if (await isSwitchOn(this.db.manager, 'refund_fail')) {
      if (lastAttempt) await this.markFailed(orderId);
      throw new Error(`Simulated refund provider failure (attempt ${attempt} of ${job.opts.attempts ?? 1})`);
    }

    return this.db.transaction(async (m) => {
      const order = await lockOrder(m, orderId);
      if (order.paymentStatus !== 'refund_pending') return 'not_pending';
      await m.query(
        `UPDATE orders SET status = 'refunded', payment_status = 'refunded', refunded_at = clock_timestamp(), updated_at = clock_timestamp()
         WHERE id = $1`,
        [orderId],
      );
      // No restock (no returns flow, plan F3), the coupon stays used (E5), the completed count stays (G6).
      await addToOutbox(m, 'event', 'OrderRefunded', eventPayload(await loadOrderView(m, orderId)));
      this.logger.log(`Refunded order #${order.number}`);
      return 'refunded';
    });
  }

  private async markFailed(orderId: string): Promise<void> {
    await this.db.transaction(async (m) => {
      const order = await lockOrder(m, orderId);
      if (order.paymentStatus !== 'refund_pending') return;
      await m.query(`UPDATE orders SET payment_status = 'refund_failed', updated_at = clock_timestamp() WHERE id = $1`, [orderId]);
      this.logger.warn(`Refund for order #${order.number} failed after all retries`);
    });
  }
}
