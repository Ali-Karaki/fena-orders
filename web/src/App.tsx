import { NavLink, Route, Routes } from 'react-router';
import type { Currency } from './api';
import { Alert } from './components/ui';
import { CataloguePage } from './pages/CataloguePage';
import { useShop } from './shop';

function CurrencyPicker() {
  const { currency, currencyLocked, setBrowseCurrency } = useShop();
  return (
    <label className="currency" title={currencyLocked ? 'Orders are in your account currency' : undefined}>
      <span className="sr-only">Currency</span>
      <select value={currency} disabled={currencyLocked} onChange={(e) => setBrowseCurrency(e.target.value as Currency)}>
        <option value="GBP">£ GBP</option>
        <option value="EUR">€ EUR</option>
      </select>
    </label>
  );
}

export function App() {
  const { notice, setNotice, basketCount } = useShop();
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand">
            Fena <span>Orders</span>
          </NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>
              Shop
            </NavLink>
            <NavLink to="/basket">
              Basket{basketCount > 0 && <span className="count">{basketCount}</span>}
            </NavLink>
          </nav>
          <div className="topbar-right">
            <CurrencyPicker />
          </div>
        </div>
      </header>
      <main className="page">
        {notice && (
          <Alert kind="info" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        <Routes>
          <Route path="/" element={<CataloguePage />} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </>
  );
}
