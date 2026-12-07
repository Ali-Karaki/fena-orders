import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ApiError, type BasketLine, type Product, type Quote } from '../api';
import { EmailForm } from '../components/EmailForm';
import { Alert, QuantityStepper, Spinner } from '../components/ui';
import { categoryLabel, money } from '../format';
import { useShop } from '../shop';
import { maxOrderable } from './CataloguePage';

function Summary({ quote }: { quote: Quote }) {
  const m = (minor: number) => money(minor, quote.currency);
  return (
    <div className="card summary">
      <h2>Review</h2>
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

function BasketLines({ products }: { products: Map<string, Product> }) {
  const { basket, setQuantity, remove } = useShop();
  return (
    <ul className="basket">
      {basket.map((line) => {
        const p = products.get(line.productId);
        if (!p) return null;
        return (
          <li key={line.productId} className="card basket-line">
            <div className="basket-name">
              <strong>{p.name}</strong>
              <span className="muted small">
                {categoryLabel(p.category)} · {money(p.priceMinor, p.currency)} each, ex VAT
              </span>
            </div>
            <QuantityStepper
              value={line.quantity}
              max={Math.max(line.quantity, maxOrderable(p))}
              onChange={(q) => setQuantity(p.id, q)}
              label={p.name}
            />
            <span className="basket-sum">{money(p.priceMinor * line.quantity, p.currency)}</span>
            <button className="link danger-link" onClick={() => remove(p.id)}>
              Remove
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function BasketPage() {
  const { basket, products, customer, email, clearBasket, setNotice } = useShop();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const byId = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const lines: BasketLine[] = useMemo(() => basket.filter((l) => byId.has(l.productId)), [basket, byId]);

  const quote = useQuery({
    queryKey: ['quote', email, lines, couponCode],
    queryFn: () => api.quote(email!, lines, couponCode),
    enabled: customer !== undefined && lines.length > 0,
    retry: false,
  });

  // One Idempotency-Key per basket: a retry of the same basket cannot create a second order.
  const signature = JSON.stringify([email, lines, couponCode]);
  const keyRef = useRef<{ signature: string; key: string } | null>(null);
  if (keyRef.current?.signature !== signature) keyRef.current = { signature, key: crypto.randomUUID() };

  const place = useMutation({
    mutationFn: () => api.placeOrder(email!, lines, couponCode, keyRef.current!.key),
    onSuccess: (order) => {
      clearBasket();
      setNotice(null);
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      navigate(`/orders/${order.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'out_of_stock') void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });

  if (!products) return <Spinner />;
  if (lines.length === 0) {
    return (
      <section className="narrow">
        <h1>Basket</h1>
        <p className="muted">Your basket is empty.</p>
        <Link to="/">Browse products</Link>
      </section>
    );
  }

  return (
    <section>
      <h1>Basket</h1>
      <div className="checkout">
        <div>
          <BasketLines products={byId} />
          {customer && (
            <div className="card coupon-picker">
              <label htmlFor="coupon">Coupon</label>
              <select id="coupon" value={couponCode ?? ''} onChange={(e) => setCouponCode(e.target.value || null)}>
                <option value="">No coupon</option>
                {customer.coupons.map((c) => (
                  <option key={c.code} value={c.code} disabled={!c.usable}>
                    {c.code}: {c.discountPercentage}% off {c.category ?? 'everything'}
                    {c.expired ? ' (expired)' : c.used ? ' (used)' : ''}
                  </option>
                ))}
              </select>
              {customer.coupons.length === 0 && <span className="muted small">You have no coupons.</span>}
            </div>
          )}
        </div>
        <div>
          {!customer ? (
            <div className="card">
              <h2>Who is ordering?</h2>
              <p className="muted small">We need your email to work out VAT for your delivery country and place the order.</p>
              <EmailForm />
            </div>
          ) : (
            <>
              {quote.error && <Alert kind="error">{quote.error.message}</Alert>}
              {quote.isPending && <Spinner label="Working out your total" />}
              {quote.data && <Summary quote={quote.data} />}
              {place.error && <Alert kind="error">{place.error.message}</Alert>}
              <button
                className="primary block"
                disabled={!quote.data || place.isPending}
                onClick={() => place.mutate()}
              >
                {place.isPending ? 'Placing order…' : `Place order${quote.data ? ` · ${money(quote.data.totalMinor, quote.data.currency)}` : ''}`}
              </button>
              <p className="muted small">
                Ordering as {customer.email}. You will have 10 minutes to pay; the stock is held for you until then.
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
