import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, type Order } from '../api';
import { PriceTable } from '../components/PriceTable';
import { Alert, Badge, Spinner } from '../components/ui';
import { CANCEL_REASON_LABEL, countdown, dateTime, ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL } from '../format';
import { useNow } from '../hooks';
import { useShop } from '../shop';
import { isLive } from './OrdersPage';

function Timeline({ order }: { order: Order }) {
  const events: [string, string][] = [
    [order.createdAt, 'Order placed'],
    ...order.paymentAttempts.map((a): [string, string] => [a.at, a.outcome === 'succeeded' ? 'Payment succeeded' : 'Payment failed']),
  ];
  if (order.cancelledAt) events.push([order.cancelledAt, `Cancelled: ${CANCEL_REASON_LABEL[order.cancelReason!]}`]);
  if (order.refundRequestedAt) events.push([order.refundRequestedAt, 'Refund requested']);
  if (order.refundedAt) events.push([order.refundedAt, 'Refunded']);
  events.sort(([a], [b]) => a.localeCompare(b));
  return (
    <ol className="timeline">
      {events.map(([at, label], i) => (
        <li key={i}>
          <span className="muted small">{dateTime(at)}</span> {label}
        </li>
      ))}
    </ol>
  );
}

export function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { refillBasket } = useShop();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const now = useNow();
  const [message, setMessage] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);

  const order = useQuery({
    queryKey: ['order', id],
    queryFn: () => api.order(id!),
    refetchInterval: (q) => (q.state.data && isLive(q.state.data) ? 2000 : false),
  });

  const settle = (updated: Order | undefined) => {
    if (updated) queryClient.setQueryData(['order', id], updated);
    void queryClient.invalidateQueries({ queryKey: ['order', id] });
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
    void queryClient.invalidateQueries({ queryKey: ['customer'] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  };

  const act = useMutation({
    mutationFn: async (action: 'pay-ok' | 'pay-fail' | 'cancel' | 'refund') => {
      if (action === 'cancel') return api.cancel(id!);
      if (action === 'refund') return api.refund(id!);
      // A new Idempotency-Key for every attempt the customer makes (plan H6).
      return api.pay(id!, action === 'pay-ok' ? 'succeeded' : 'failed', crypto.randomUUID());
    },
    onMutate: () => setMessage(null),
    onSuccess: (updated) => {
      settle(updated);
      if (updated.status === 'cancelled') {
        // Cancelled by the customer or by the 3rd failed payment: items go back to the basket (plan A2).
        refillBasket(updated.lines);
        setMessage({ kind: 'info', text: 'This order is cancelled. Its items are back in your basket.' });
      } else if (updated.paymentStatus === 'failed') {
        setMessage({ kind: 'error', text: `Payment failed. ${updated.paymentAttemptsLeft} attempt(s) left.` });
      } else if (updated.paymentStatus === 'paid') {
        setMessage({ kind: 'success', text: 'Payment received. A confirmation email is on its way.' });
      } else if (updated.paymentStatus === 'refund_pending') {
        setMessage({ kind: 'info', text: 'Refund requested. It is being processed.' });
      }
    },
    onError: (e) => {
      const changed = e instanceof ApiError ? (e.details.order as Order | undefined) : undefined;
      settle(changed);
      if (e instanceof ApiError && e.code === 'coupon_used' && changed) refillBasket(changed.lines);
      setMessage({ kind: 'error', text: e.message });
    },
  });

  if (order.error) return <Alert kind="error">{order.error.message}</Alert>;
  if (!order.data) return <Spinner />;
  const o = order.data;
  const left = o.status === 'pending_payment' ? countdown(o.expiresAt, now) : null;
  const busy = act.isPending;
  const can = (a: Order['actions'][number]) => o.actions.includes(a);

  return (
    <section>
      <p className="small">
        <Link to="/orders">← Your orders</Link>
      </p>
      <div className="page-head">
        <h1>Order #{o.number}</h1>
        <div className="badges">
          <Badge status={o.status}>{ORDER_STATUS_LABEL[o.status]}</Badge>
          <Badge status={o.paymentStatus}>{PAYMENT_STATUS_LABEL[o.paymentStatus]}</Badge>
        </div>
      </div>
      <p className="muted small">
        Placed {dateTime(o.createdAt)} · {o.customerEmail} · delivery to {o.deliveryCountry === 'GB' ? 'the UK' : 'Ireland'}
      </p>

      {message && (
        <Alert kind={message.kind} onClose={() => setMessage(null)}>
          {message.text}
          {message.kind === 'info' && o.status === 'cancelled' && (
            <>
              {' '}
              <button className="link" onClick={() => navigate('/basket')}>
                Go to basket
              </button>
            </>
          )}
        </Alert>
      )}

      <div className="checkout">
        <div className="card">
          <PriceTable quote={o} />
        </div>
        <div className="stack">
          {o.status === 'pending_payment' && (
            <div className="card">
              <h2 className="flush">Payment</h2>
              {left ? (
                <p>
                  Pay within <strong className="warn-text">{left}</strong> or the order is cancelled and the stock released.
                </p>
              ) : (
                <p className="warn-text">The time to pay has run out. This order is being cancelled.</p>
              )}
              <p className="muted small">
                This is a simulation: choose how the payment goes. {o.paymentAttemptsLeft} attempt(s) left.
              </p>
              <div className="actions">
                <button className="primary" disabled={busy || !can('pay')} onClick={() => act.mutate('pay-ok')}>
                  Pay (succeeds)
                </button>
                <button disabled={busy || !can('pay')} onClick={() => act.mutate('pay-fail')}>
                  Pay (fails)
                </button>
                <button className="danger" disabled={busy || !can('cancel')} onClick={() => act.mutate('cancel')}>
                  Cancel order
                </button>
              </div>
            </div>
          )}

          {o.status === 'confirmed' && (
            <div className="card">
              <h2 className="flush">Refund</h2>
              {o.paymentStatus === 'refund_pending' && <p>Your refund is being processed…</p>}
              {o.paymentStatus === 'refund_failed' && (
                <p className="error-text">The refund could not be completed. You can ask for it again.</p>
              )}
              {o.paymentStatus === 'paid' && o.refundDeadline && (
                <p className="muted">
                  {can('refund')
                    ? `You can ask for a full refund until ${dateTime(o.refundDeadline)}.`
                    : `The 14-day refund period ended on ${dateTime(o.refundDeadline)}.`}
                </p>
              )}
              {can('refund') && (
                <button disabled={busy} onClick={() => act.mutate('refund')}>
                  {o.paymentStatus === 'refund_failed' ? 'Try the refund again' : 'Request full refund'}
                </button>
              )}
            </div>
          )}

          {o.status === 'cancelled' && (
            <div className="card">
              <h2 className="flush">Cancelled</h2>
              <p>{CANCEL_REASON_LABEL[o.cancelReason!]}.</p>
              <button
                onClick={() => {
                  refillBasket(o.lines);
                  navigate('/basket');
                }}
              >
                Order these items again
              </button>
            </div>
          )}

          <div className="card">
            <h2 className="flush">History</h2>
            <Timeline order={o} />
          </div>
        </div>
      </div>
    </section>
  );
}
