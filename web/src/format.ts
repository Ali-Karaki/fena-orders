import type { Category, Currency, OrderStatus, PaymentStatus } from './api';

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

export const CANCEL_REASON_LABEL = {
  expired: 'Not paid within 10 minutes',
  customer: 'Cancelled by you',
  payment_failed: 'Three payment attempts failed',
  coupon_used: 'Its coupon was used on another order',
} as const;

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
