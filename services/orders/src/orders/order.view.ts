import { MAX_FAILED_PAYMENTS, refundDeadline } from '../domain/policy.js';
import type {
  CancelReason,
  Category,
  Country,
  Currency,
  OrderStatus,
  PaymentOutcome,
  PaymentStatus,
} from '../domain/types.js';
import { allowedActions, type OrderAction } from './order-actions.js';
import type { OrderLine } from './order-line.entity.js';
import type { Order } from './order.entity.js';
import type { PaymentAttempt } from './payment-attempt.entity.js';

export interface OrderView {
  id: string;
  number: number;
  customerEmail: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  cancelReason: CancelReason | null;
  currency: Currency;
  deliveryCountry: Country;
  vatRatePercent: number;
  coupon: { code: string; discountPercentage: number; category: Category } | null;
  lines: {
    productId: string;
    productName: string;
    category: Category;
    unitPriceMinor: number;
    quantity: number;
    backorderedQuantity: number;
    netMinor: number;
    discountMinor: number;
    vatMinor: number;
    totalMinor: number;
  }[];
  netMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
  failedPaymentCount: number;
  paymentAttemptsLeft: number;
  paymentAttempts: { outcome: PaymentOutcome; at: string }[];
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  refundRequestedAt: string | null;
  refundedAt: string | null;
  refundDeadline: string | null;
  actions: OrderAction[];
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toOrderView(order: Order, lines: OrderLine[], attempts: PaymentAttempt[], now: Date): OrderView {
  return {
    id: order.id,
    number: order.number,
    customerEmail: order.customerEmail,
    status: order.status,
    paymentStatus: order.paymentStatus,
    cancelReason: order.cancelReason,
    currency: order.currency,
    deliveryCountry: order.deliveryCountry,
    vatRatePercent: order.vatRateBp / 100,
    coupon:
      order.couponCode && order.couponPercentage !== null
        ? { code: order.couponCode, discountPercentage: order.couponPercentage, category: order.couponCategory }
        : null,
    lines: [...lines]
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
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
    netMinor: order.netMinor,
    discountMinor: order.discountMinor,
    vatMinor: order.vatMinor,
    totalMinor: order.totalMinor,
    failedPaymentCount: order.failedPaymentCount,
    paymentAttemptsLeft: order.status === 'pending_payment' ? MAX_FAILED_PAYMENTS - order.failedPaymentCount : 0,
    paymentAttempts: [...attempts]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((a) => ({ outcome: a.outcome, at: a.createdAt.toISOString() })),
    createdAt: order.createdAt.toISOString(),
    expiresAt: order.expiresAt.toISOString(),
    paidAt: iso(order.paidAt),
    cancelledAt: iso(order.cancelledAt),
    refundRequestedAt: iso(order.refundRequestedAt),
    refundedAt: iso(order.refundedAt),
    refundDeadline: order.paidAt ? refundDeadline(order.paidAt).toISOString() : null,
    actions: allowedActions(order, now),
  };
}
