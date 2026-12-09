/** Types and calls for the Orders API and the Notifications stub. */

export type Currency = 'GBP' | 'EUR';
export type Country = 'GB' | 'IE';
export type Category = 'furniture' | 'electronics' | null;
export type OrderStatus = 'pending_payment' | 'confirmed' | 'cancelled' | 'refunded';
export type PaymentStatus =
  | 'pending'
  | 'failed'
  | 'paid'
  | 'expired'
  | 'cancelled'
  | 'refund_pending'
  | 'refunded'
  | 'refund_failed';
export type OrderAction = 'pay' | 'cancel' | 'refund';

export interface Product {
  id: string;
  name: string;
  shortDescription: string;
  category: Category;
  currency: Currency;
  priceMinor: number;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  availability: 'in_stock' | 'low_stock' | 'backorder' | 'sold_out';
}

export interface Coupon {
  code: string;
  discountPercentage: number;
  category: Category;
  expired: boolean;
  used: boolean;
  usable: boolean;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  deliveryCountry: Country;
  orderCurrency: Currency;
  completedOrdersCount: number;
  abandonedOrdersCount: number;
  coupons: Coupon[];
}

export interface PricedLine {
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

export interface Totals {
  netMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
}

export interface Quote extends Totals {
  currency: Currency;
  deliveryCountry: Country;
  vatRatePercent: number;
  coupon: { code: string; discountPercentage: number; category: Category } | null;
  lines: PricedLine[];
}

/** The quote endpoint also says how long an order placed now would have to be paid. */
export interface QuoteResponse extends Quote {
  paymentWindowSeconds: number;
}

export interface Order extends Quote {
  id: string;
  number: number;
  customerEmail: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  cancelReason: 'expired' | 'customer' | 'payment_failed' | 'coupon_used' | null;
  failedPaymentCount: number;
  paymentAttemptsLeft: number;
  paymentAttempts: { outcome: 'succeeded' | 'failed'; at: string }[];
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  refundRequestedAt: string | null;
  refundedAt: string | null;
  refundDeadline: string | null;
  actions: OrderAction[];
}

export interface Email {
  eventId: string;
  to: string;
  subject: string;
  text: string;
  sentAt: string;
}

export interface BasketLine {
  productId: string;
  quantity: number;
}

/** An error the API explained: `code` is stable, `message` is for people. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { 'content-type': 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'network', 'Could not reach the server. Check your connection and try again.');
  }
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const error = (body as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)
      ?.error;
    const problems = (error?.details?.problems as string[] | undefined)?.join('; ');
    throw new ApiError(
      res.status,
      error?.code ?? 'error',
      problems ? `${error?.message} ${problems}` : (error?.message ?? `Request failed (${res.status}).`),
      error?.details ?? {},
    );
  }
  return body as T;
}

const json = (method: string, body?: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method,
  headers,
  body: body === undefined ? undefined : JSON.stringify(body),
});
const q = encodeURIComponent;

export const api = {
  products: (currency: Currency) => call<Product[]>(`/api/products?currency=${currency}`),
  customer: (email: string) => call<Customer>(`/api/customers/lookup?email=${q(email)}`),
  quote: (email: string, lines: BasketLine[], couponCode: string | null) =>
    call<QuoteResponse>('/api/orders/quote', json('POST', { email, lines, couponCode })),
  placeOrder: (email: string, lines: BasketLine[], couponCode: string | null, key: string) =>
    call<Order>('/api/orders', json('POST', { email, lines, couponCode }, { 'Idempotency-Key': key })),
  orders: (email: string) => call<Order[]>(`/api/orders?email=${q(email)}`),
  order: (id: string) => call<Order>(`/api/orders/${q(id)}`),
  pay: (id: string, outcome: 'succeeded' | 'failed', key: string) =>
    call<Order>(`/api/orders/${q(id)}/payments`, json('POST', { outcome }, { 'Idempotency-Key': key })),
  cancel: (id: string) => call<Order>(`/api/orders/${q(id)}/cancel`, json('POST')),
  refund: (id: string) => call<Order>(`/api/orders/${q(id)}/refund`, json('POST')),
  simulation: () => call<{ refundFail: boolean }>('/api/simulation'),
  setRefundFail: (enabled: boolean) =>
    call<{ refundFail: boolean }>('/api/simulation/refund-fail', json('PUT', { enabled })),
  emailFailSwitch: () => call<{ enabled: boolean }>('/stub/fail-switch'),
  setEmailFail: (enabled: boolean) => call<{ enabled: boolean }>('/stub/fail-switch', json('PUT', { enabled })),
  emails: () => call<Email[]>('/stub/emails'),
};
