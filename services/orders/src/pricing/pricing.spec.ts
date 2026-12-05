import { describe, expect, it } from 'vitest';
import { DomainError } from '../domain/errors.js';
import { randomInt, seededRandom } from '../domain/random.js';
import { CATEGORIES, type Category } from '../domain/types.js';
import { divideRoundHalfUp, priceOrder, type PricingCoupon, type PricingLineInput } from './pricing.js';
import { VAT_RATE_BP } from './vat.js';

const line = (unitPriceMinor: number, quantity: number, category: Category = 'furniture'): PricingLineInput => ({
  productId: `p-${unitPriceMinor}-${category}`,
  productName: 'Item',
  category,
  unitPriceMinor,
  quantity,
});
const coupon = (percentage: number, category: Category = null): PricingCoupon => ({
  code: 'TEST',
  percentage,
  category,
});

describe('divideRoundHalfUp', () => {
  it('rounds halves up and everything else to the nearest', () => {
    expect(divideRoundHalfUp(5, 10)).toBe(1); // 0.5
    expect(divideRoundHalfUp(4, 10)).toBe(0); // 0.4
    expect(divideRoundHalfUp(15, 10)).toBe(2); // 1.5
    expect(divideRoundHalfUp(14, 10)).toBe(1); // 1.4
    expect(divideRoundHalfUp(0, 7)).toBe(0);
  });

  it('refuses negative or unsafe inputs instead of guessing', () => {
    expect(() => divideRoundHalfUp(-1, 10)).toThrow(RangeError);
    expect(() => divideRoundHalfUp(1.5, 10)).toThrow(RangeError);
    expect(() => divideRoundHalfUp(1, 0)).toThrow(RangeError);
  });
});

describe('priceOrder', () => {
  it('adds UK VAT at 20% with no coupon', () => {
    const order = priceOrder([line(1000, 2)], VAT_RATE_BP.GB, null);
    expect(order).toMatchObject({ netMinor: 2000, discountMinor: 0, vatMinor: 400, totalMinor: 2400 });
  });

  it('adds Irish VAT at 23%, rounding each line half up', () => {
    // 1234 x 23% = 283.82 -> 284
    const order = priceOrder([line(1234, 1)], VAT_RATE_BP.IE, null);
    expect(order).toMatchObject({ netMinor: 1234, vatMinor: 284, totalMinor: 1518 });
  });

  it('takes the discount before VAT, each rounded half up', () => {
    // net 5, 10% -> 0.5 -> 1 discount; VAT on 4 at 20% = 0.8 -> 1
    const order = priceOrder([line(5, 1)], VAT_RATE_BP.GB, coupon(10));
    expect(order).toMatchObject({ netMinor: 5, discountMinor: 1, vatMinor: 1, totalMinor: 5 });
  });

  it('rounds per line, so totals are sums of rounded lines', () => {
    // Each line: net 50 at 23% = 11.5 -> 12. Rounding the order instead would give 23, not 24.
    const order = priceOrder([line(50, 1, 'furniture'), line(50, 1, 'electronics')], VAT_RATE_BP.IE, null);
    expect(order.vatMinor).toBe(24);
  });

  it('applies a category coupon only to lines in that category', () => {
    const order = priceOrder([line(10000, 1, 'furniture'), line(10000, 1, 'electronics')], 2000, coupon(15, 'furniture'));
    expect(order.lines.map((l) => l.discountMinor)).toEqual([1500, 0]);
    expect(order).toMatchObject({ netMinor: 20000, discountMinor: 1500, vatMinor: 3700, totalMinor: 22200 });
  });

  it('applies a coupon with no category to every line, including products with no category', () => {
    const order = priceOrder([line(10000, 1, 'furniture'), line(2000, 1, null)], 2000, coupon(10));
    expect(order.lines.map((l) => l.discountMinor)).toEqual([1000, 200]);
  });

  it('refuses a category coupon when no line is in its category', () => {
    const attempt = () => priceOrder([line(1000, 1, 'furniture'), line(1000, 1, null)], 2000, coupon(20, 'electronics'));
    expect(attempt).toThrow(DomainError);
    expect(attempt).toThrow(expect.objectContaining({ code: 'coupon_not_applicable' }));
  });

  it('charges no VAT on a line discounted 100%', () => {
    const order = priceOrder([line(4999, 3)], 2300, coupon(100));
    expect(order).toMatchObject({ discountMinor: 14997, vatMinor: 0, totalMinor: 0 });
  });

  it('refuses an empty order', () => {
    expect(() => priceOrder([], 2000, null)).toThrow(expect.objectContaining({ code: 'empty_order' }));
  });

  // Randomised check of the rules every priced order must keep. Fixed seeds, so a failure is reproducible.
  it('keeps its arithmetic rules for 2000 random orders', () => {
    const categories: Category[] = [...CATEGORIES, null];
    for (let seed = 1; seed <= 2000; seed++) {
      const random = seededRandom(seed);
      const pick = <T>(xs: readonly T[]) => xs[randomInt(random, 0, xs.length - 1)];
      const lines = Array.from({ length: randomInt(random, 1, 6) }, (_, i) => ({
        ...line(randomInt(random, 1, 2_000_000), randomInt(random, 1, 99), pick(categories)),
        productId: `p${i}`,
      }));
      const vat = pick(Object.values(VAT_RATE_BP));
      const c = random() < 0.7 ? coupon(randomInt(random, 1, 100), pick(categories)) : null;
      const applicable = (cat: Category) => c !== null && (c.category === null || c.category === cat);

      let order;
      try {
        order = priceOrder(lines, vat, c);
      } catch (e) {
        // The only refusal: a category coupon matching no line.
        expect((e as DomainError).code, `seed ${seed}`).toBe('coupon_not_applicable');
        expect(lines.some((l) => applicable(l.category)), `seed ${seed}`).toBe(false);
        continue;
      }

      for (const l of order.lines) {
        expect(l.netMinor).toBe(l.unitPriceMinor * l.quantity);
        expect(l.totalMinor).toBe(l.netMinor - l.discountMinor + l.vatMinor);
        if (!applicable(l.category)) expect(l.discountMinor, `seed ${seed}`).toBe(0);
        // Within half a minor unit of the exact amount; an exact half rounds up.
        const discountError = l.discountMinor * 100 - (applicable(l.category) ? l.netMinor * c!.percentage : 0);
        expect(discountError > -50 && discountError <= 50, `seed ${seed} discount`).toBe(true);
        const vatError = l.vatMinor * 10_000 - (l.netMinor - l.discountMinor) * vat;
        expect(vatError > -5000 && vatError <= 5000, `seed ${seed} vat`).toBe(true);
        expect(l.discountMinor).toBeGreaterThanOrEqual(0);
        expect(l.discountMinor).toBeLessThanOrEqual(l.netMinor);
      }
      const sum = (k: 'netMinor' | 'discountMinor' | 'vatMinor' | 'totalMinor') =>
        order.lines.reduce((t, l) => t + l[k], 0);
      expect(order.netMinor).toBe(sum('netMinor'));
      expect(order.discountMinor).toBe(sum('discountMinor'));
      expect(order.vatMinor).toBe(sum('vatMinor'));
      expect(order.totalMinor).toBe(sum('totalMinor'));
      expect(order.totalMinor).toBe(order.netMinor - order.discountMinor + order.vatMinor);
    }
  });
});
