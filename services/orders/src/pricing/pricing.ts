import { DomainError } from '../domain/errors.js';
import type { Category } from '../domain/types.js';

export interface PricingLineInput {
  productId: string;
  productName: string;
  category: Category;
  unitPriceMinor: number;
  quantity: number;
}

export interface PricingCoupon {
  code: string;
  percentage: number;
  /** null: discounts every line. */
  category: Category;
}

export interface PricedLine extends PricingLineInput {
  netMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
}

export interface PricedOrder {
  lines: PricedLine[];
  netMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
}

/** numerator / denominator rounded half up, for non-negative integers, without floating point. */
export function divideRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || numerator < 0 || denominator <= 0) {
    throw new RangeError(`divideRoundHalfUp needs safe non-negative integers, got ${numerator}/${denominator}`);
  }
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/** Whether a coupon discounts a line: a category coupon only lines in its category (plan E2). */
export function couponAppliesTo(coupon: PricingCoupon, category: Category): boolean {
  return coupon.category === null || coupon.category === category;
}

/**
 * Prices an order (plan D1, D2). All money is integer minor units. Per line, rounded half up:
 * discount = round(net x %), VAT = round((net - discount) x rate). Totals are sums of the lines.
 * A category coupon with no line in its category is refused.
 */
export function priceOrder(lines: PricingLineInput[], vatRateBp: number, coupon: PricingCoupon | null): PricedOrder {
  if (lines.length === 0) throw new DomainError('empty_order', 'An order needs at least one product.');
  if (coupon && !lines.some((l) => couponAppliesTo(coupon, l.category))) {
    throw new DomainError(
      'coupon_not_applicable',
      `Coupon ${coupon.code} only applies to ${coupon.category} products, and none are in this order.`,
    );
  }

  const priced = lines.map((line): PricedLine => {
    const netMinor = line.unitPriceMinor * line.quantity;
    const discountMinor =
      coupon && couponAppliesTo(coupon, line.category) ? divideRoundHalfUp(netMinor * coupon.percentage, 100) : 0;
    const vatMinor = divideRoundHalfUp((netMinor - discountMinor) * vatRateBp, 10_000);
    return { ...line, netMinor, discountMinor, vatMinor, totalMinor: netMinor - discountMinor + vatMinor };
  });

  const sum = (key: 'netMinor' | 'discountMinor' | 'vatMinor' | 'totalMinor') =>
    priced.reduce((total, l) => total + l[key], 0);
  return {
    lines: priced,
    netMinor: sum('netMinor'),
    discountMinor: sum('discountMinor'),
    vatMinor: sum('vatMinor'),
    totalMinor: sum('totalMinor'),
  };
}
