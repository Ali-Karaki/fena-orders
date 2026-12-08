import type { EntityManager } from 'typeorm';
import { Customer } from '../customers/customer.entity.js';
import { DomainError } from '../domain/errors.js';
import type { CancelReason, PaymentStatus } from '../domain/types.js';
import { addToOutbox } from '../outbox/outbox.js';
import { Product } from '../products/product.entity.js';
import { OrderLine } from './order-line.entity.js';
import { Order } from './order.entity.js';
import { eventPayload, loadOrderView } from './order-loading.js';

/**
 * State changes shared by the API and the worker. Every one runs inside the caller's
 * transaction and follows one lock order (plan H8): the order row, then the customer row,
 * then product rows by id. Exactly one of pay / cancel / expire / refund can win (plan H5).
 */

/** Locks the order row and reads it fresh. */
export async function lockOrder(m: EntityManager, id: string): Promise<Order> {
  const order = await m
    .getRepository(Order)
    .createQueryBuilder('o')
    .where('o.id = :id', { id })
    .setLock('pessimistic_write')
    .getOne();
  if (!order) throw new DomainError('order_not_found', 'Order not found.', 404);
  return order;
}

export async function lockCustomer(m: EntityManager, id: string): Promise<Customer> {
  return m
    .getRepository(Customer)
    .createQueryBuilder('c')
    .where('c.id = :id', { id })
    .setLock('pessimistic_write')
    .getOneOrFail();
}

/**
 * The database clock right now. clock_timestamp(), not now(): now() is the transaction's start,
 * and a payment that waited for the order lock across the deadline would otherwise still be
 * accepted. A decision reads the clock once and records that same moment, so a payment accepted
 * before the deadline is never recorded after it.
 */
export async function dbClock(m: EntityManager): Promise<Date> {
  const [row]: { at: Date }[] = await m.query('SELECT clock_timestamp() AS at');
  return row.at;
}

/** Reasons that count as an abandoned order on the customer (plan G5). */
const ABANDONED: CancelReason[] = ['expired', 'customer', 'payment_failed'];

/**
 * Cancels an unpaid order: puts back the stock it took (not the backordered part, plan F3),
 * counts it as abandoned where the plan says so, and records OrderCancelled with the reason.
 * The caller has locked the order and checked it is `pending_payment`.
 */
export async function cancelUnpaid(
  m: EntityManager,
  order: Order,
  reason: CancelReason,
  paymentStatus: PaymentStatus,
): Promise<void> {
  if (order.status !== 'pending_payment') {
    throw new Error(`cancelUnpaid on order ${order.id} in status ${order.status}`);
  }
  const customer = await lockCustomer(m, order.customerId);
  const lines = await m.getRepository(OrderLine).find({ where: { orderId: order.id }, order: { productId: 'ASC' } });
  for (const line of lines) {
    const reserved = line.quantity - line.backorderedQuantity;
    if (reserved > 0) {
      await m
        .getRepository(Product)
        .createQueryBuilder()
        .update()
        .set({ inStock: () => `in_stock + ${reserved}` })
        .where('id = :id', { id: line.productId })
        .execute();
    }
  }
  if (ABANDONED.includes(reason)) {
    await m.increment(Customer, { id: customer.id }, 'abandonedOrdersCount', 1);
  }
  await m.query(
    `UPDATE orders SET status = 'cancelled', payment_status = $2, cancel_reason = $3,
       cancelled_at = clock_timestamp(), updated_at = clock_timestamp() WHERE id = $1`,
    [order.id, paymentStatus, reason],
  );
  const view = await loadOrderView(m, order.id);
  await addToOutbox(m, 'event', 'OrderCancelled', eventPayload(view, { reason }));
}

/** Expires the order if its window has passed at `at` (plan G2, H1). Returns whether it did. */
export async function expireIfDue(m: EntityManager, order: Order, at?: Date): Promise<boolean> {
  if (order.status !== 'pending_payment') return false;
  const now = at ?? (await dbClock(m));
  if (now < order.expiresAt) return false;
  await cancelUnpaid(m, order, 'expired', 'expired');
  return true;
}
