import { useNavigate, useSearchParams } from 'react-router';
import { EmailForm } from '../components/EmailForm';
import { categoryLabel } from '../format';
import { useShop } from '../shop';

export function AccountPage() {
  const { customer, email, signOut } = useShop();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  if (!email || !customer) {
    return (
      <section className="narrow">
        <h1>Who is ordering?</h1>
        <p className="muted">
          Enter the email address of a customer account. There are no passwords in this demo: the email only
          picks which customer you are.
        </p>
        <div className="card">
          <EmailForm onDone={() => navigate(params.get('next') ?? '/')} />
        </div>
      </section>
    );
  }

  return (
    <section className="narrow">
      <h1>{customer.name}</h1>
      <p className="muted">{customer.email}</p>
      <div className="card facts">
        <div>
          <span className="muted small">Delivery country</span>
          <strong>{customer.deliveryCountry === 'GB' ? 'United Kingdom' : 'Ireland'}</strong>
        </div>
        <div>
          <span className="muted small">Pays in</span>
          <strong>{customer.orderCurrency}</strong>
        </div>
        <div>
          <span className="muted small">Completed orders</span>
          <strong>{customer.completedOrdersCount}</strong>
        </div>
        <div>
          <span className="muted small">Abandoned orders</span>
          <strong>{customer.abandonedOrdersCount}</strong>
        </div>
      </div>
      <h2>Your coupons</h2>
      {customer.coupons.length === 0 ? (
        <p className="muted">No coupons on this account.</p>
      ) : (
        <ul className="coupons">
          {customer.coupons.map((c) => (
            <li key={c.code} className={c.usable ? '' : 'unusable'}>
              <code>{c.code}</code> {c.discountPercentage}% off {c.category ? `${categoryLabel(c.category).toLowerCase()}` : 'everything'}
              {c.expired && <span className="badge badge-neutral">Expired</span>}
              {c.used && <span className="badge badge-neutral">Used</span>}
            </li>
          ))}
        </ul>
      )}
      <button onClick={signOut}>Use a different email</button>
    </section>
  );
}
