import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { Env } from '../config/env.js';
import { CustomersService } from '../customers/customers.service.js';
import { DomainError } from '../domain/errors.js';
import { IdempotencyService, type StoredResponse } from '../idempotency/idempotency.service.js';
import { addToOutbox } from '../outbox/outbox.js';
import { Product } from '../products/product.entity.js';
import type { OrderRequest } from './dto.js';
import { draftOrder } from './order-draft.js';
import { eventPayload, loadOrderView } from './order-loading.js';
import { OrderLine } from './order-line.entity.js';
import { cancelUnpaid, dbClock, expireIfDue, lockOrder } from './order-transitions.js';
import { Order } from './order.entity.js';
import type { OrderView } from './order.view.js';
import { toQuoteView, type QuoteResponse } from './quote.view.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly customers: CustomersService,
    private readonly idempotency: IdempotencyService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * What the order would cost now, with every rule checked, without saving or reserving anything;
   * plus how long the customer will have to pay once it is placed.
   */
  async quote(request: OrderRequest): Promise<QuoteResponse> {
    const customer = await this.customers.findByEmail(this.db.manager, request.email);
    return {
      ...toQuoteView(await draftOrder(this.db.manager, customer, request, false)),
      paymentWindowSeconds: this.config.get('ORDER_EXPIRY_SECONDS', { infer: true }),
    };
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
      // One clock reading for both times, so the window is exactly ORDER_EXPIRY_SECONDS long.
      const createdAt = await dbClock(m);
      const expiresAt = new Date(createdAt.getTime() + this.config.get('ORDER_EXPIRY_SECONDS', { infer: true }) * 1000);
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
        createdAt,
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

  /**
   * The customer cancels an unpaid order (plan A3): stock goes back and it counts as abandoned.
   * If its window has already passed, it is expired instead and the cancel is refused.
   */
  async cancel(id: string): Promise<OrderView> {
    const { expired, view } = await this.db.transaction(async (m) => {
      const order = await lockOrder(m, id);
      if (await expireIfDue(m, order)) return { expired: true, view: null };
      if (order.status !== 'pending_payment') {
        throw new DomainError('order_not_cancellable', `Order #${order.number} is ${order.status} and can no longer be cancelled.`, 409);
      }
      await cancelUnpaid(m, order, 'customer', 'cancelled');
      return { expired: false, view: await loadOrderView(m, id) };
    });
    if (expired) throw new DomainError('order_expired', 'This order has expired and was cancelled.', 409);
    return view!;
  }
}
