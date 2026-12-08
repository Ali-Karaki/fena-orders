import type { EntityManager } from 'typeorm';
import { DomainError } from '../domain/errors.js';
import { OrderLine } from './order-line.entity.js';
import { Order } from './order.entity.js';
import { toOrderView, type OrderView } from './order.view.js';
import { PaymentAttempt } from './payment-attempt.entity.js';

/** Database time, so every instance agrees on "now" whatever its own clock says. */
export async function dbNow(manager: EntityManager): Promise<Date> {
  const [row]: { now: Date }[] = await manager.query('SELECT clock_timestamp() AS now');
  return row.now;
}

export async function loadOrderView(manager: EntityManager, id: string): Promise<OrderView> {
  const order = await manager.getRepository(Order).findOneBy({ id });
  if (!order) throw new DomainError('order_not_found', 'Order not found.', 404);
  // One after another: inside a transaction the manager has a single connection.
  const lines = await manager.getRepository(OrderLine).findBy({ orderId: id });
  const attempts = await manager.getRepository(PaymentAttempt).findBy({ orderId: id });
  const now = await dbNow(manager);
  return toOrderView(order, lines, attempts, now);
}

/** The order as other services see it in events: the view without what only the UI needs. */
export function eventPayload(view: OrderView, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const { actions: _actions, paymentAttempts: _attempts, ...order } = view;
  return { orderId: view.id, ...extra, order };
}
