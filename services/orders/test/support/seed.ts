import { CUSTOMERS, PRODUCTS } from '../../src/scripts/seed-data.js';

/** A seeded product by name, so tests read like the catalogue. */
export function product(name: string) {
  const p = PRODUCTS.find((x) => x.name === name);
  if (!p) throw new Error(`No seeded product called ${name}`);
  return p;
}

export function customer(email: string) {
  const c = CUSTOMERS.find((x) => x.email === email);
  if (!c) throw new Error(`No seeded customer ${email}`);
  return c;
}

export const line = (name: string, quantity = 1) => ({ productId: product(name).id, quantity });
