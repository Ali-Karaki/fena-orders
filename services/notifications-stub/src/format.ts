/** Turns order events into the email a customer would get. Pure, so it is easy to test. */

export interface EventJob {
  eventId: string;
  name: string;
  occurredAt: string;
  payload: { orderId: string; order: OrderPayload; [k: string]: unknown };
}

interface OrderPayload {
  number: number;
  customerEmail: string;
  currency: 'GBP' | 'EUR';
  vatRatePercent: number;
  coupon: { code: string; discountPercentage: number } | null;
  lines: { productName: string; quantity: number; backorderedQuantity: number; totalMinor: number }[];
  netMinor: number;
  discountMinor: number;
  vatMinor: number;
  totalMinor: number;
}

export interface Email {
  eventId: string;
  to: string;
  subject: string;
  text: string;
  sentAt: string;
}

const money = (minor: number, currency: 'GBP' | 'EUR') =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);

/** The events this service emails about; anything else is acknowledged and dropped. */
export const EMAILED_EVENTS = ['OrderPaid', 'OrderRefunded'];

export function renderEmail(job: EventJob, now = new Date()): Email | null {
  const o = job.payload.order;
  const m = (minor: number) => money(minor, o.currency);
  const lines = o.lines.map((l) => {
    const backorder = l.backorderedQuantity > 0 ? ` (${l.backorderedQuantity} on backorder)` : '';
    return `  ${l.quantity} x ${l.productName}${backorder}  ${m(l.totalMinor)}`;
  });
  const totals = [
    `  Subtotal  ${m(o.netMinor)}`,
    ...(o.coupon ? [`  Discount (${o.coupon.code}, ${o.coupon.discountPercentage}%)  -${m(o.discountMinor)}`] : []),
    `  VAT (${o.vatRatePercent}%)  ${m(o.vatMinor)}`,
    `  Total  ${m(o.totalMinor)}`,
  ];

  if (job.name === 'OrderPaid') {
    return {
      eventId: job.eventId,
      to: o.customerEmail,
      subject: `Order #${o.number} confirmed`,
      text: [`Thank you for your order #${o.number}. Your payment was received.`, '', ...lines, '', ...totals].join('\n'),
      sentAt: now.toISOString(),
    };
  }
  if (job.name === 'OrderRefunded') {
    return {
      eventId: job.eventId,
      to: o.customerEmail,
      subject: `Refund for order #${o.number}`,
      text: [`We have refunded ${m(o.totalMinor)} for order #${o.number} to your original payment method.`, '', ...lines].join(
        '\n',
      ),
      sentAt: now.toISOString(),
    };
  }
  return null;
}
