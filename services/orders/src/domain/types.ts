/** Value sets from the brief (section 6) and the status table (plan G3). */

export const COUNTRIES = ['GB', 'IE'] as const;
export type Country = (typeof COUNTRIES)[number];

export const CURRENCIES = ['GBP', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CATEGORIES = ['furniture', 'electronics'] as const;
/** null means "no category": a product in none, or a coupon valid on every line. */
export type Category = (typeof CATEGORIES)[number] | null;

export const ORDER_STATUSES = ['pending_payment', 'confirmed', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'pending',
  'failed',
  'paid',
  'expired',
  'cancelled',
  'refund_pending',
  'refunded',
  'refund_failed',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CANCEL_REASONS = ['expired', 'customer', 'payment_failed', 'coupon_used'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

export const PAYMENT_OUTCOMES = ['succeeded', 'failed'] as const;
export type PaymentOutcome = (typeof PAYMENT_OUTCOMES)[number];

/** Builds a SQL CHECK list, e.g. `'GB','IE'`, for migrations. */
export function sqlList(values: readonly string[]): string {
  return values.map((v) => `'${v}'`).join(',');
}
