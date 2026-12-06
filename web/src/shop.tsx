import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, type BasketLine, type Currency, type Customer, type Product } from './api';

/** Most of one product in a basket (plan F4). */
export const MAX_QUANTITY = 99;

interface Shop {
  /** The email the customer gave, kept in this browser (plan C1). */
  email: string | null;
  customer: Customer | undefined;
  signIn(email: string): Promise<void>;
  signOut(): void;
  /** The customer's currency once known; before that, the one picked to browse in (plan C2, C4). */
  currency: Currency;
  currencyLocked: boolean;
  setBrowseCurrency(c: Currency): void;
  products: Product[] | undefined;
  productsError: Error | null;
  basket: BasketLine[];
  basketCount: number;
  add(productId: string, quantity: number): void;
  setQuantity(productId: string, quantity: number): void;
  remove(productId: string): void;
  clearBasket(): void;
  /** Puts a cancelled order's lines back so it can be ordered again (plan A2). */
  refillBasket(lines: BasketLine[]): void;
  notice: string | null;
  setNotice(n: string | null): void;
}

const ShopContext = createContext<Shop | null>(null);

function stored<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      if (v === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(v));
    },
    [key],
  );
  return [value, set];
}

export function ShopProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = stored<string | null>('fena.email', null);
  const [browseCurrency, setBrowseCurrency] = stored<Currency>('fena.currency', 'GBP');
  const [basket, setBasket] = stored<BasketLine[]>('fena.basket', []);
  const [notice, setNotice] = useState<string | null>(null);

  const customerQuery = useQuery({
    queryKey: ['customer', email],
    queryFn: () => api.customer(email!),
    enabled: email !== null,
    retry: (count, e) => !(e instanceof ApiError && e.status === 404) && count < 2,
  });
  const customer = customerQuery.data;
  // A stored email that no longer matches a customer is forgotten.
  useEffect(() => {
    if (customerQuery.error instanceof ApiError && customerQuery.error.status === 404) setEmail(null);
  }, [customerQuery.error, setEmail]);

  const currency = customer?.orderCurrency ?? browseCurrency;
  const productsQuery = useQuery({ queryKey: ['products', currency], queryFn: () => api.products(currency) });

  // Once the customer is known, the basket moves to their currency: lines with no price in it go (plan C4).
  useEffect(() => {
    if (!customer || !productsQuery.data || productsQuery.data[0]?.currency !== customer.orderCurrency) return;
    if (browseCurrency !== customer.orderCurrency) setBrowseCurrency(customer.orderCurrency);
    const sold = new Set(productsQuery.data.map((p) => p.id));
    const kept = basket.filter((l) => sold.has(l.productId));
    if (kept.length !== basket.length) {
      setBasket(kept);
      const n = basket.length - kept.length;
      setNotice(
        `${n} item${n > 1 ? 's' : ''} in your basket ${n > 1 ? 'are' : 'is'} not sold in ${customer.orderCurrency} and ${n > 1 ? 'were' : 'was'} removed. Prices are now in ${customer.orderCurrency}.`,
      );
    }
  }, [customer, productsQuery.data, basket, browseCurrency, setBasket, setBrowseCurrency]);

  const signIn = useCallback(
    async (raw: string) => {
      const found = await queryClient.fetchQuery({ queryKey: ['customer', raw.trim().toLowerCase()], queryFn: () => api.customer(raw) });
      setEmail(found.email);
    },
    [queryClient, setEmail],
  );

  const value = useMemo<Shop>(() => {
    const upsert = (productId: string, quantity: number, mode: 'add' | 'set') => {
      const existing = basket.find((l) => l.productId === productId);
      const next = Math.max(0, Math.min(MAX_QUANTITY, mode === 'add' ? (existing?.quantity ?? 0) + quantity : quantity));
      const others = basket.filter((l) => l.productId !== productId);
      setBasket(next === 0 ? others : existing ? basket.map((l) => (l.productId === productId ? { productId, quantity: next } : l)) : [...others, { productId, quantity: next }]);
    };
    return {
      email,
      customer,
      signIn,
      signOut: () => {
        setEmail(null);
        setNotice(null);
      },
      currency,
      currencyLocked: customer !== undefined,
      setBrowseCurrency,
      products: productsQuery.data,
      productsError: productsQuery.error,
      basket,
      basketCount: basket.reduce((n, l) => n + l.quantity, 0),
      add: (id, q) => upsert(id, q, 'add'),
      setQuantity: (id, q) => upsert(id, q, 'set'),
      remove: (id) => setBasket(basket.filter((l) => l.productId !== id)),
      clearBasket: () => setBasket([]),
      refillBasket: (lines) => {
        setBasket(lines.map((l) => ({ productId: l.productId, quantity: l.quantity })));
        setNotice('The items from your cancelled order are back in your basket.');
      },
      notice,
      setNotice,
    };
  }, [email, customer, signIn, setEmail, currency, setBrowseCurrency, productsQuery.data, productsQuery.error, basket, setBasket, notice]);

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop(): Shop {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error('useShop outside ShopProvider');
  return shop;
}
