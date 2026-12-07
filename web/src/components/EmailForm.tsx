import { useState, type FormEvent } from 'react';
import { ApiError } from '../api';
import { useShop } from '../shop';

/** Seeded customers, listed so reviewers can try each case without looking them up. */
export const DEMO_CUSTOMERS = [
  { email: 'amelia@example.com', note: 'UK, GBP, every kind of coupon' },
  { email: 'oliver@example.com', note: 'UK, GBP' },
  { email: 'isla@example.com', note: 'UK, GBP, no coupons' },
  { email: 'harry@example.com', note: 'UK, pays in EUR' },
  { email: 'aoife@example.ie', note: 'Ireland, EUR' },
  { email: 'cian@example.ie', note: 'Ireland, EUR, 50% coupon' },
  { email: 'niamh@example.ie', note: 'Ireland, pays in GBP' },
  { email: 'sean@example.ie', note: 'Ireland, EUR, only expired coupons' },
];

export function EmailForm({ onDone, showDemo = true }: { onDone?: () => void; showDemo?: boolean }) {
  const { signIn } = useShop();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(value: string, e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(value);
      onDone?.();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 404
          ? 'No customer has that email address, so an order cannot be placed with it.'
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="email-form">
      <form onSubmit={(e) => void submit(email, e)} className="inline-form">
        <label htmlFor="email">Your email</label>
        <div className="inline-form-row">
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className="primary" disabled={busy}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </div>
      </form>
      {error && <p className="error-text" role="alert">{error}</p>}
      {showDemo && (
        <details className="demo">
          <summary>Demo customers</summary>
          <ul>
            {DEMO_CUSTOMERS.map((c) => (
              <li key={c.email}>
                <button className="link" type="button" disabled={busy} onClick={() => void submit(c.email)}>
                  {c.email}
                </button>{' '}
                <span className="muted small">{c.note}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
