import type { Category, Country, Currency } from '../domain/types.js';

/**
 * Demo data in the brief's shapes (section 6). The brief says data is provided; none was,
 * so this generates it. A fixed random seed makes every run identical (plan J5), and the
 * hand-written parts cover each edge case the rules care about.
 */

/** mulberry32: a tiny deterministic PRNG. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = rng(20261209);
const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

/** A v4-shaped UUID from the seeded generator, so ids are stable between runs. */
function uuid(): string {
  const hex = Array.from({ length: 32 }, () => int(0, 15).toString(16));
  hex[12] = '4';
  hex[16] = ((int(0, 15) & 0x3) | 0x8).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/** A price ending in 99 pence/cents, between min and max whole units. */
const price = (min: number, max: number) => int(min, max) * 100 + 99;

export interface SeedCoupon {
  id: string;
  code: string;
  expired: boolean;
  discountPercentage: number;
  category: Category;
}

export interface SeedCustomer {
  id: string;
  name: string;
  email: string;
  deliveryCountry: Country;
  orderCurrency: Currency;
  completedOrdersCount: number;
  abandonedOrdersCount: number;
  coupons: SeedCoupon[];
}

export interface SeedProduct {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  category: Category;
  priceGbpMinor: number | null;
  priceEurMinor: number | null;
}

// --- Coupons ---------------------------------------------------------------------------

type CouponTemplate = Omit<SeedCoupon, 'id'>;
const WELCOME: CouponTemplate = { code: 'WELCOME10', expired: false, discountPercentage: 10, category: null };
const SOFA: CouponTemplate = { code: 'SOFA15', expired: false, discountPercentage: 15, category: 'furniture' };
const TECH: CouponTemplate = { code: 'TECH20', expired: false, discountPercentage: 20, category: 'electronics' };
const SPRING: CouponTemplate = { code: 'SPRING25', expired: true, discountPercentage: 25, category: null };
const DESK: CouponTemplate = { code: 'DESK30', expired: true, discountPercentage: 30, category: 'furniture' };
const VIP: CouponTemplate = { code: 'VIP50', expired: false, discountPercentage: 50, category: null };

const coupons = (...templates: CouponTemplate[]): SeedCoupon[] =>
  templates.map((t) => ({ id: uuid(), ...t }));

// --- Customers -------------------------------------------------------------------------

function customer(
  name: string,
  email: string,
  deliveryCountry: Country,
  orderCurrency: Currency,
  couponList: SeedCoupon[],
): SeedCustomer {
  return {
    id: uuid(),
    name,
    email,
    deliveryCountry,
    orderCurrency,
    completedOrdersCount: int(0, 12),
    abandonedOrdersCount: int(0, 4),
    coupons: couponList,
  };
}

export const CUSTOMERS: SeedCustomer[] = [
  // Every coupon kind, valid and expired: the reviewer's main account.
  customer('Amelia Hughes', 'amelia@example.com', 'GB', 'GBP', coupons(WELCOME, SOFA, TECH, SPRING, DESK)),
  customer('Oliver Bennett', 'oliver@example.com', 'GB', 'GBP', coupons(WELCOME, TECH)),
  // No coupons at all.
  customer('Isla Morgan', 'isla@example.com', 'GB', 'GBP', []),
  customer('Harry Patel', 'harry@example.com', 'GB', 'EUR', coupons(SOFA)),
  // Ireland, euros.
  customer('Aoife Murphy', 'aoife@example.ie', 'IE', 'EUR', coupons(WELCOME, SOFA, TECH, SPRING)),
  customer('Cian Byrne', 'cian@example.ie', 'IE', 'EUR', coupons(VIP)),
  // Ireland, paying in pounds (plan J5): Irish VAT on a GBP order.
  customer('Niamh Kelly', 'niamh@example.ie', 'IE', 'GBP', coupons(WELCOME, DESK)),
  // Only expired coupons.
  customer('Sean Walsh', 'sean@example.ie', 'IE', 'EUR', coupons(SPRING, DESK)),
];

// --- Products --------------------------------------------------------------------------

type Prices = 'both' | 'gbp' | 'eur' | 'none';

function product(
  name: string,
  shortDescription: string,
  category: Category,
  stock: number | 'random',
  allowSellingWhenOutOfStock: boolean,
  prices: Prices,
  range: [number, number],
): SeedProduct {
  const gbp = price(...range);
  // Euro prices are set separately, not converted: roughly 1.15x, rounded to .99.
  const eur = Math.round((gbp * 1.15) / 100) * 100 - 1;
  return {
    id: uuid(),
    name,
    shortDescription,
    inStock: stock === 'random' ? int(5, 60) : stock,
    allowSellingWhenOutOfStock,
    category,
    priceGbpMinor: prices === 'both' || prices === 'gbp' ? gbp : null,
    priceEurMinor: prices === 'both' || prices === 'eur' ? eur : null,
  };
}

export const PRODUCTS: SeedProduct[] = [
  // Furniture
  product('Oak Dining Table', 'Solid oak, seats six.', 'furniture', 'random', false, 'both', [450, 900]),
  product('Linen Sofa', 'Three-seater in natural linen.', 'furniture', 'random', false, 'both', [700, 1400]),
  product('Walnut Bookcase', 'Five shelves, walnut veneer.', 'furniture', 'random', false, 'both', [180, 320]),
  product('Standing Desk', 'Electric, height adjustable.', 'furniture', 'random', false, 'both', [300, 550]),
  product('Accent Armchair', 'Velvet, mustard yellow.', 'furniture', 'random', false, 'both', [220, 380]),
  // Low stock: two customers racing for the last units.
  product('Rattan Lounge Chair', 'Hand-woven; few made each season.', 'furniture', 2, false, 'both', [260, 340]),
  // Out of stock, not sellable: shown as sold out, cannot be ordered.
  product('Marble Coffee Table', 'Carrara marble top.', 'furniture', 0, false, 'both', [350, 600]),
  // Out of stock but sellable: ordered quantity is backordered (plan F2).
  product('Made-to-order Bed Frame', 'Built after you order.', 'furniture', 0, true, 'both', [600, 950]),
  // Low stock and sellable when out: part in stock, part backordered.
  product('Teak Garden Bench', 'Weather-proof teak.', 'furniture', 3, true, 'both', [200, 300]),
  // Sold in the UK only.
  product('Chesterfield Footstool', 'UK workshop, GBP price only.', 'furniture', 'random', false, 'gbp', [120, 200]),

  // Electronics
  product('Noise-cancelling Headphones', 'Over-ear, 30-hour battery.', 'electronics', 'random', false, 'both', [180, 350]),
  product('4K Monitor', '27-inch IPS panel.', 'electronics', 'random', false, 'both', [280, 450]),
  product('Mechanical Keyboard', 'Hot-swappable switches.', 'electronics', 'random', false, 'both', [90, 160]),
  product('Smart Speaker', 'Room-filling sound.', 'electronics', 'random', false, 'both', [60, 140]),
  product('Wireless Charger', 'Charges two devices.', 'electronics', 1, false, 'both', [25, 45]),
  // Sold in the euro catalogue only.
  product('Euro-plug Desk Lamp', 'EU plug, EUR price only.', 'electronics', 'random', false, 'eur', [40, 80]),
  product('Robot Vacuum', 'Maps every room.', 'electronics', 0, true, 'both', [250, 400]),

  // No category: only a coupon with no category discounts these (plan E2).
  product('Gift Card', 'Spend it on anything.', null, 'random', false, 'both', [25, 25]),
  product('Scented Candle', 'Fig and cedar.', null, 'random', false, 'both', [18, 30]),
  product('Wool Throw', 'Merino, charcoal grey.', null, 'random', false, 'both', [45, 90]),

  // No price in either currency: hidden everywhere (plan C4).
  product('Prototype Lamp', 'Not yet priced.', 'electronics', 'random', false, 'none', [50, 50]),
];
