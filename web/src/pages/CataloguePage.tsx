import { useMemo, useState } from 'react';
import type { Category, Product } from '../api';
import { Alert, QuantityStepper, Spinner } from '../components/ui';
import { categoryLabel, money } from '../format';
import { MAX_QUANTITY, useShop } from '../shop';

const AVAILABILITY: Record<Product['availability'], (p: Product) => string> = {
  in_stock: () => 'In stock',
  low_stock: (p) => `Only ${p.inStock} left`,
  backorder: () => 'Made to order',
  sold_out: () => 'Sold out',
};

/** How many can go in the basket: stock, unless the product sells beyond it. */
export function maxOrderable(p: Product): number {
  return p.allowSellingWhenOutOfStock ? MAX_QUANTITY : Math.min(MAX_QUANTITY, p.inStock);
}

function ProductCard({ product }: { product: Product }) {
  const { add, basket } = useShop();
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const inBasket = basket.find((l) => l.productId === product.id)?.quantity ?? 0;
  const max = maxOrderable(product) - inBasket;
  const soldOut = product.availability === 'sold_out';

  return (
    <article className="card product">
      <div className="product-top">
        <span className="chip">{categoryLabel(product.category)}</span>
        <span className={`stock stock-${product.availability}`}>{AVAILABILITY[product.availability](product)}</span>
      </div>
      <h3>{product.name}</h3>
      <p className="muted">{product.shortDescription}</p>
      <p className="price">
        {money(product.priceMinor, product.currency)} <span className="muted small">ex VAT</span>
      </p>
      {!soldOut && max > 0 ? (
        <div className="product-buy">
          <QuantityStepper value={Math.min(quantity, max)} max={max} onChange={setQuantity} label={product.name} />
          <button
            className="primary"
            onClick={() => {
              add(product.id, Math.min(quantity, max));
              setQuantity(1);
              setAdded(true);
              setTimeout(() => setAdded(false), 1500);
            }}
          >
            {added ? 'Added ✓' : 'Add to basket'}
          </button>
        </div>
      ) : (
        <p className="muted small">{soldOut ? 'Unavailable' : `All ${inBasket} available are in your basket`}</p>
      )}
    </article>
  );
}

export function CataloguePage() {
  const { products, productsError, currency } = useShop();
  const [category, setCategory] = useState<Category | 'all'>('all');
  const shown = useMemo(
    () => products?.filter((p) => category === 'all' || p.category === category) ?? [],
    [products, category],
  );

  return (
    <section>
      <div className="page-head">
        <h1>Shop</h1>
        <div className="filters" role="group" aria-label="Category">
          {(['all', 'furniture', 'electronics', null] as const).map((c) => (
            <button key={String(c)} className={category === c ? 'pill active' : 'pill'} onClick={() => setCategory(c)}>
              {c === 'all' ? 'All' : categoryLabel(c)}
            </button>
          ))}
        </div>
      </div>
      <p className="muted">
        Prices in {currency}, before VAT. VAT for your delivery country is added at checkout.
      </p>
      {productsError && <Alert kind="error">{productsError.message}</Alert>}
      {!products && !productsError && <Spinner label="Loading products" />}
      <div className="grid">
        {shown.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </section>
  );
}
