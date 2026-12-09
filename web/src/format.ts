import type { Category, Currency, Order, OrderStatus, PaymentStatus } from './api';

export function money(minor: number, currency: Currency): string {
  return new Intl.NumberFormat(currency === 'GBP' ? 'en-GB' : 'en-IE', { style: 'currency', currency }).format(
    minor / 100,
  );
}

export const dateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export const categoryLabel = (c: Category) => (c === null ? 'Other' : c[0].toUpperCase() + c.slice(1));

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Not paid yet',
  failed: 'Payment failed',
  paid: 'Paid',
  expired: 'Expired',
  cancelled: 'Cancelled',
  refund_pending: 'Refund in progress',
  refunded: 'Refunded',
  refund_failed: 'Refund failed',
};

/** A payment window in words: "10 minutes", "90 seconds". */
export function windowLabel(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) return seconds === 60 ? '1 minute' : `${seconds / 60} minutes`;
  return `${seconds} seconds`;
}

/** Why an order was cancelled, with its own payment window for an expired one. */
export function cancelReasonLabel(order: Pick<Order, 'cancelReason' | 'createdAt' | 'expiresAt'>): string {
  switch (order.cancelReason) {
    case 'expired':
      return `Not paid within ${windowLabel(Math.round((Date.parse(order.expiresAt) - Date.parse(order.createdAt)) / 1000))}`;
    case 'customer':
      return 'Cancelled by you';
    case 'payment_failed':
      return 'Three payment attempts failed';
    case 'coupon_used':
      return 'Its coupon was used on another order';
    default:
      return 'Cancelled';
  }
}

/** Tone of a status badge. */
export function tone(status: OrderStatus | PaymentStatus): 'good' | 'warn' | 'bad' | 'neutral' {
  if (status === 'confirmed' || status === 'paid' || status === 'refunded') return 'good';
  if (status === 'pending_payment' || status === 'pending' || status === 'refund_pending') return 'warn';
  if (status === 'failed' || status === 'refund_failed' || status === 'expired') return 'bad';
  return 'neutral';
}

/** "4:59" until the given time, or null once it has passed. */
export function countdown(untilIso: string, now: number): string | null {
  const ms = Date.parse(untilIso) - now;
  if (ms <= 0) return null;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
