import { refundDeadline } from '../domain/policy.js';
import type { Order } from './order.entity.js';

export type OrderAction = 'pay' | 'cancel' | 'refund';

/**
 * What the customer may do with an order now (brief 7.5). The same rules are enforced again
 * under the row lock when an action is taken; this list only drives the UI.
 */
export function allowedActions(
  order: Pick<Order, 'status' | 'paymentStatus' | 'expiresAt' | 'paidAt'>,
  now: Date,
): OrderAction[] {
  if (order.status === 'pending_payment') {
    return now < order.expiresAt ? ['pay', 'cancel'] : [];
  }
  if (order.status === 'confirmed' && order.paidAt) {
    // A failed refund can be asked for again even after the window (plan G4).
    if (order.paymentStatus === 'refund_failed') return ['refund'];
    if (order.paymentStatus === 'paid' && now <= refundDeadline(order.paidAt)) return ['refund'];
  }
  return [];
}
