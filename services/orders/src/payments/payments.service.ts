import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Coupon } from '../customers/coupon.entity.js';
import { Customer } from '../customers/customer.entity.js';
import { DomainError } from '../domain/errors.js';
import { MAX_FAILED_PAYMENTS } from '../domain/policy.js';
import type { PaymentOutcome } from '../domain/types.js';
import { IdempotencyService, type StoredResponse } from '../idempotency/idempotency.service.js';
import { eventPayload, loadOrderView } from '../orders/order-loading.js';
import { cancelUnpaid, dbClock, expireIfDue, lockCustomer, lockOrder } from '../orders/order-transitions.js';
import type { Order } from '../orders/order.entity.js';
import type { OrderView } from '../orders/order.view.js';
import { PaymentAttempt } from '../orders/payment-attempt.entity.js';
import { addToOutbox } from '../outbox/outbox.js';

/** An error body stored with the idempotency key, for refusals that still change the order. */
function refusal(code: string, message: string, order: OrderView, details: Record<string, unknown> = {}) {
  return { error: { code, message, details: { ...details, order } } };
}

export type PaymentResponse = OrderView | ReturnType<typeof refusal>;

/**
 * Simulated payments (brief 7.2, plan G1). The caller picks the outcome; there is no provider.
 * Each attempt runs under the order row lock, so it cannot race a cancel, the expiry sweep or
 * another payment (plan H5).
 */
@Injectable()
export class PaymentsService {
  constructor(private readonly idempotency: IdempotencyService) {}

  pay(orderId: string, outcome: PaymentOutcome, key: string): Promise<StoredResponse<PaymentResponse>> {
    return this.idempotency.run<PaymentResponse>(`pay:${orderId}`, key, { outcome }, async (m) => {
      const order = await lockOrder(m, orderId);
      // One reading of the clock, after the lock: the deadline is checked against it and a
      // successful payment is recorded at it.
      const at = await dbClock(m);

      // Refused once the window has passed, even if the sweep has not run yet (plan G2).
      if (await expireIfDue(m, order, at)) {
        return {
          status: 409,
          body: refusal('order_expired', 'This order expired before it was paid.', await loadOrderView(m, orderId)),
        };
      }
      if (order.status !== 'pending_payment') {
        throw new DomainError('order_not_payable', `Order #${order.number} is ${order.status} and cannot be paid.`, 409);
      }
      return outcome === 'succeeded' ? this.succeed(m, order, at) : this.fail(m, order);
    });
  }

  private async succeed(m: EntityManager, order: Order, at: Date): Promise<{ status: number; body: PaymentResponse }> {
    const customer = await lockCustomer(m, order.customerId);

    if (order.couponId) {
      const coupon = await m
        .getRepository(Coupon)
        .createQueryBuilder('c')
        .where('c.id = :id', { id: order.couponId })
        .setLock('pessimistic_write')
        .getOneOrFail();
      if (coupon.usedByOrderId) {
        // Another order spent the coupon first (plan E7): cancel this one at once, give its stock
        // back, and let the customer re-order. Not a failed payment, not an abandoned order.
        const [usedOn]: { number: number }[] = await m.query('SELECT number FROM orders WHERE id = $1', [
          coupon.usedByOrderId,
        ]);
        await cancelUnpaid(m, order, 'coupon_used', 'cancelled');
        return {
          status: 409,
          body: refusal(
            'coupon_used',
            `Coupon ${coupon.code} was already used on order #${usedOn.number}. This order was cancelled; its items are back in your basket.`,
            await loadOrderView(m, order.id),
            { couponCode: coupon.code, usedOnOrderNumber: usedOn.number },
          ),
        };
      }
      await m.query('UPDATE customer_coupons SET used_by_order_id = $2, used_at = $3 WHERE id = $1', [
        coupon.id,
        order.id,
        at,
      ]);
    }

    await m.insert(PaymentAttempt, { id: randomUUID(), orderId: order.id, outcome: 'succeeded', createdAt: at });
    await m.query(
      `UPDATE orders SET status = 'confirmed', payment_status = 'paid', paid_at = $2, updated_at = $2 WHERE id = $1`,
      [order.id, at],
    );
    await m.increment(Customer, { id: customer.id }, 'completedOrdersCount', 1);
    const view = await loadOrderView(m, order.id);
    await addToOutbox(m, 'event', 'OrderPaid', eventPayload(view));
    return { status: 200, body: view };
  }

  private async fail(m: EntityManager, order: Order): Promise<{ status: number; body: PaymentResponse }> {
    await m.insert(PaymentAttempt, { id: randomUUID(), orderId: order.id, outcome: 'failed' });
    const failed = order.failedPaymentCount + 1;
    await m.query('UPDATE orders SET failed_payment_count = $2, updated_at = clock_timestamp() WHERE id = $1', [order.id, failed]);
    if (failed >= MAX_FAILED_PAYMENTS) {
      // The 3rd failure cancels the order and releases its stock (plan A2).
      await cancelUnpaid(m, { ...order, failedPaymentCount: failed }, 'payment_failed', 'failed');
    } else {
      await m.query("UPDATE orders SET payment_status = 'failed' WHERE id = $1", [order.id]);
    }
    return { status: 200, body: await loadOrderView(m, order.id) };
  }
}
