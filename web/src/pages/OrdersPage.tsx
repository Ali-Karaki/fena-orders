import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api, type Order } from '../api';
import { EmailForm } from '../components/EmailForm';
import { Alert, Badge, Spinner } from '../components/ui';
import { countdown, dateTime, money, ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from '../format';
import { useNow } from '../hooks';
import { useShop } from '../shop';

/** Orders the worker may still change (expiry, refunds): keep them fresh. */
export const isLive = (o: Order) => o.status === 'pending_payment' || o.paymentStatus === 'refund_pending';

export function OrdersPage() {
  const { customer, email } = useShop();
  const now = useNow();
  const orders = useQuery({
    queryKey: ['orders', email],
    queryFn: () => api.orders(email!),
    enabled: customer !== undefined,
    refetchInterval: (q) => (q.state.data?.some(isLive) ? 2000 : false),
  });

  if (!customer) {
    return (
      <section className="narrow">
        <h1>Your orders</h1>
        <div className="card">
          <EmailForm />
        </div>
      </section>
    );
  }

  return (
    <section>
      <h1>Your orders</h1>
      {orders.error && <Alert kind="error">{orders.error.message}</Alert>}
      {orders.isPending && <Spinner />}
      {orders.data?.length === 0 && (
        <p className="muted">
          No orders yet. <Link to="/">Browse products</Link>
        </p>
      )}
      <ul className="order-list">
        {orders.data?.map((o) => {
          const left = o.status === 'pending_payment' ? countdown(o.expiresAt, now) : null;
          return (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="card order-row">
                <div>
                  <strong>Order #{o.number}</strong>
                  <span className="muted small">
                    {dateTime(o.createdAt)} · {o.lines.reduce((n, l) => n + l.quantity, 0)} item(s)
                  </span>
                </div>
                <div className="badges">
                  <Badge status={o.status}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                  <Badge status={o.paymentStatus}>{PAYMENT_STATUS_LABEL[o.paymentStatus]}</Badge>
                  {left && <span className="small warn-text">Pay within {left}</span>}
                </div>
                <strong className="order-total">{money(o.totalMinor, o.currency)}</strong>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
