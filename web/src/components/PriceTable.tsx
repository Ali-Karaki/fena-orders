import type { Quote } from '../api';
import { money } from '../format';

/** Lines, discount, VAT and totals of a quote or an order. */
export function PriceTable({ quote }: { quote: Quote }) {
  const m = (minor: number) => money(minor, quote.currency);
  return (
    <div className="price-table">
      <table className="lines">
        <thead>
          <tr>
            <th>Product</th>
            <th className="num">Qty</th>
            <th className="num">Price</th>
            <th className="num">Discount</th>
            <th className="num">VAT</th>
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {quote.lines.map((l) => (
            <tr key={l.productId}>
              <td>
                {l.productName}
                {l.backorderedQuantity > 0 && (
                  <div className="small warn-text">{l.backorderedQuantity} on backorder, shipped when made</div>
                )}
              </td>
              <td className="num">{l.quantity}</td>
              <td className="num">{m(l.netMinor)}</td>
              <td className="num">{l.discountMinor ? `−${m(l.discountMinor)}` : '–'}</td>
              <td className="num">{m(l.vatMinor)}</td>
              <td className="num">{m(l.totalMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="totals">
        <dt>Subtotal (ex VAT)</dt>
        <dd>{m(quote.netMinor)}</dd>
        {quote.coupon && (
          <>
            <dt>
              Discount <code>{quote.coupon.code}</code> {quote.coupon.discountPercentage}%
              {quote.coupon.category && ` on ${quote.coupon.category}`}
            </dt>
            <dd>−{m(quote.discountMinor)}</dd>
          </>
        )}
        <dt>VAT {quote.vatRatePercent}% ({quote.deliveryCountry === 'GB' ? 'UK' : 'Ireland'})</dt>
        <dd>{m(quote.vatMinor)}</dd>
        <dt className="grand">Total</dt>
        <dd className="grand">{m(quote.totalMinor)}</dd>
      </dl>
    </div>
  );
}
