import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { DomainError } from '../domain/errors.js';
import { REFUND_WINDOW_DAYS } from '../domain/policy.js';
import { loadOrderView } from '../orders/order-loading.js';
import { lockOrder } from '../orders/order-transitions.js';
import type { OrderView } from '../orders/order.view.js';
import { addToOutbox } from '../outbox/outbox.js';

/**
 * Full refunds of paid orders (brief 7.4). The request only records the intent and queues the
 * work, in one transaction (plan G4): a crash or a Redis outage cannot lose it. The worker then
 * talks to the (simulated) provider.
 */
@Injectable()
export class RefundsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  request(orderId: string): Promise<OrderView> {
    return this.db.transaction(async (m) => {
      const order = await lockOrder(m, orderId);
      if (order.status !== 'confirmed' || !order.paidAt) {
        throw new DomainError('refund_not_allowed', `Order #${order.number} is ${order.status}; only paid orders can be refunded.`, 409);
      }
      if (order.paymentStatus === 'refund_pending') {
        throw new DomainError('refund_not_allowed', `A refund for order #${order.number} is already in progress.`, 409);
      }
      if (order.paymentStatus === 'paid') {
        const [{ open }]: { open: boolean }[] = await m.query(
          `SELECT clock_timestamp() <= $1::timestamptz + make_interval(days => $2) AS open`,
          [order.paidAt, REFUND_WINDOW_DAYS],
        );
        if (!open) {
          throw new DomainError(
            'refund_window_passed',
            `Refunds are possible within ${REFUND_WINDOW_DAYS} days of payment; that time has passed for order #${order.number}.`,
            409,
          );
        }
      }
      // paid within the window, or refund_failed (which may be asked for again at any time).
      await m.query(
        `UPDATE orders SET payment_status = 'refund_pending', refund_requested_at = clock_timestamp(), updated_at = clock_timestamp()
         WHERE id = $1`,
        [order.id],
      );
      await addToOutbox(m, 'job', 'ProcessRefund', { orderId: order.id });
      return loadOrderView(m, order.id);
    });
  }
}
