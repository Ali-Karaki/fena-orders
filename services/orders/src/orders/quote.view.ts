import type { Category, Country, Currency } from '../domain/types.js';
import type { Draft } from './order-draft.js';

export interface QuoteLineView {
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
}

export interface QuoteView {
  currency: Currency;
  deliveryCountry: Country;
  vatRatePercent: number;
  coupon: { code: string; discountPercentage: number; category: Category } | null;
  lines: QuoteLineView[];
  netMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
}

/** The quote endpoint's answer: the priced basket and the payment window an order would get. */
export interface QuoteResponse extends QuoteView {
  paymentWindowSeconds: number;
}

export function toQuoteView(d: Draft): QuoteView {
  return {
    currency: d.currency,
    deliveryCountry: d.deliveryCountry,
    vatRatePercent: d.vatRateBp / 100,
    coupon: d.coupon && { code: d.coupon.code, discountPercentage: d.coupon.discountPercentage, category: d.coupon.category },
    lines: d.lines.map((l) => ({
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
    ...d.totals,
  };
}
