import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import type { Env } from '../config/env.js';
import { CustomersService } from '../customers/customers.service.js';
import { DomainError } from '../domain/errors.js';
import { IdempotencyService, type StoredResponse } from '../idempotency/idempotency.service.js';
import { addToOutbox } from '../outbox/outbox.js';
import { Product } from '../products/product.entity.js';
import type { OrderRequest } from './dto.js';
import { draftOrder } from './order-draft.js';
import { OrderLine } from './order-line.entity.js';
import { Order } from './order.entity.js';
import { toOrderView, type OrderView } from './order.view.js';
import { PaymentAttempt } from './payment-attempt.entity.js';
import { toQuoteView, type QuoteView } from './quote.view.js';

/** The order as other services see it in events: the view without what only the UI needs. */
export function eventPayload(view: OrderView, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const { actions: _actions, paymentAttempts: _attempts, ...order } = view;
  return { orderId: view.id, ...extra, order };
}

/** Database time, so every instance agrees on "now" whatever its own clock says. */
export async function dbNow(manager: EntityManager): Promise<Date> {
  const [row]: { now: Date }[] = await manager.query('SELECT now() AS now');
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

@Injectable()
export class OrdersService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly customers: CustomersService,
    private readonly idempotency: IdempotencyService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** What the order would cost now, with every rule checked, without saving or reserving anything. */
  async quote(request: OrderRequest): Promise<QuoteView> {
    const customer = await this.customers.findByEmail(this.db.manager, request.email);
    return toQuoteView(await draftOrder(this.db.manager, customer, request, false));
  }

  /**
   * Places an order in one transaction: lock the customer, then the products in id order
   * (plan H8), check everything again, take the stock (plan F1), save the order with its
   * prices frozen (plan D4) and an OrderCreated event in the outbox.
   */
  create(request: OrderRequest, key: string): Promise<StoredResponse<OrderView>> {
    return this.idempotency.run('create_order', key, request, async (m) => {
      const customer = await this.customers.findByEmail(m, request.email, true);
      const draft = await draftOrder(m, customer, request, true);

      for (const line of draft.lines) {
        if (line.reservedQuantity > 0) {
          await m.decrement(Product, { id: line.productId }, 'inStock', line.reservedQuantity);
        }
      }

      const id = randomUUID();
      const seconds = this.config.get('ORDER_EXPIRY_SECONDS', { infer: true });
      const [{ expires_at: expiresAt }]: { expires_at: Date }[] = await m.query(
        'SELECT now() + make_interval(secs => $1) AS expires_at',
        [seconds],
      );
      await m.insert(Order, {
        id,
        customerId: customer.id,
        customerEmail: customer.email,
        deliveryCountry: draft.deliveryCountry,
        currency: draft.currency,
        vatRateBp: draft.vatRateBp,
        couponId: draft.coupon?.id ?? null,
        couponCode: draft.coupon?.code ?? null,
        couponPercentage: draft.coupon?.discountPercentage ?? null,
        couponCategory: draft.coupon?.category ?? null,
        ...draft.totals,
        status: 'pending_payment',
        paymentStatus: 'pending',
        cancelReason: null,
        failedPaymentCount: 0,
        expiresAt,
      });
      await m.insert(
        OrderLine,
        draft.lines.map((l, position) => ({
          id: randomUUID(),
          orderId: id,
          position,
          productId: l.productId,
          productName: l.productName,
          category: l.category,
          unitPriceMinor: l.unitPriceMinor,
          quantity: l.quantity,
          backorderedQuantity: l.backorderedQuantity,
          netMinor: l.netMinor,
          discountMinor: l.discountMinor,
          vatMinor: l.vatMinor,
          totalMinor: l.totalMinor,
        })),
      );

      const view = await loadOrderView(m, id);
      await addToOutbox(m, 'event', 'OrderCreated', eventPayload(view));
      return { status: 201, body: view };
    });
  }

  /** A customer's orders, newest first (brief 7.5). */
  async list(email: string): Promise<OrderView[]> {
    const customer = await this.customers.findByEmail(this.db.manager, email);
    const orders = await this.db.getRepository(Order).find({
      where: { customerId: customer.id },
      order: { createdAt: 'DESC', number: 'DESC' },
    });
    return Promise.all(orders.map((o) => loadOrderView(this.db.manager, o.id)));
  }

  get(id: string): Promise<OrderView> {
    return loadOrderView(this.db.manager, id);
  }
}
