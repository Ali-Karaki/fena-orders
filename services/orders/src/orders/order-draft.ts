import type { EntityManager } from 'typeorm';
import { Coupon } from '../customers/coupon.entity.js';
import type { Customer } from '../customers/customer.entity.js';
import { DomainError } from '../domain/errors.js';
import { MAX_MINOR } from '../domain/policy.js';
import type { Country, Currency } from '../domain/types.js';
import { priceOrder, type PricedLine, type PricedOrder } from '../pricing/pricing.js';
import { VAT_RATE_BP } from '../pricing/vat.js';
import { Product } from '../products/product.entity.js';
import { priceIn } from '../products/products.service.js';
import { Order } from './order.entity.js';

export interface DraftLineInput {
  productId: string;
  quantity: number;
}

export interface DraftInput {
  lines: DraftLineInput[];
  couponCode?: string | null;
}

export interface DraftLine extends PricedLine {
  /** Units taken from stock when the order is created. */
  reservedQuantity: number;
  /** Units not in stock, sold anyway because the product allows it (plan F2). */
  backorderedQuantity: number;
}

export interface Draft {
  customer: Customer;
  currency: Currency;
  deliveryCountry: Country;
  vatRateBp: number;
  coupon: Coupon | null;
  lines: DraftLine[];
  totals: Omit<PricedOrder, 'lines'>;
}

/**
 * Everything an order would be, checked against current data: products, prices in the
 * customer's currency, stock and the coupon. Used read-only by the quote; order creation
 * calls it with `lock` inside its transaction, after locking the customer (plan H8), so the
 * product rows are locked in id order and the stock it sees cannot change before it commits.
 */
export async function draftOrder(
  manager: EntityManager,
  customer: Customer,
  input: DraftInput,
  lock: boolean,
): Promise<Draft> {
  const ids = input.lines.map((l) => l.productId);
  if (new Set(ids).size !== ids.length) {
    throw new DomainError('duplicate_product', 'Each product can appear only once in an order; change its quantity instead.');
  }

  const query = manager
    .getRepository(Product)
    .createQueryBuilder('p')
    .where('p.id IN (:...ids)', { ids })
    .orderBy('p.id', 'ASC');
  if (lock) query.setLock('pessimistic_write');
  const products = new Map((await query.getMany()).map((p) => [p.id, p]));

  // Order and delivery details come from the customer record (plan C3).
  const currency = customer.orderCurrency;
  const short: { productId: string; name: string; requested: number; available: number }[] = [];
  const lines = input.lines.map((line) => {
    const product = products.get(line.productId);
    if (!product) {
      throw new DomainError('product_not_found', 'One of the products no longer exists.', 422, {
        productId: line.productId,
      });
    }
    const unitPriceMinor = priceIn(product, currency);
    if (unitPriceMinor === null) {
      throw new DomainError('product_not_sold_in_currency', `${product.name} is not sold in ${currency}.`, 422, {
        productId: product.id,
      });
    }
    const reservedQuantity = Math.min(line.quantity, product.inStock);
    const backorderedQuantity = line.quantity - reservedQuantity;
    if (backorderedQuantity > 0 && !product.allowSellingWhenOutOfStock) {
      short.push({ productId: product.id, name: product.name, requested: line.quantity, available: product.inStock });
    }
    return {
      input: {
        productId: product.id,
        productName: product.name,
        category: product.category,
        unitPriceMinor,
        quantity: line.quantity,
      },
      reservedQuantity,
      backorderedQuantity,
    };
  });
  if (short.length > 0) {
    const names = short.map((s) => `${s.name} (${s.available} left)`).join(', ');
    throw new DomainError('out_of_stock', `Not enough stock: ${names}.`, 409, { products: short });
  }

  const coupon = input.couponCode ? await findUsableCoupon(manager, customer, input.couponCode) : null;
  const vatRateBp = VAT_RATE_BP[customer.deliveryCountry];
  const priced = priceOrder(
    lines.map((l) => l.input),
    vatRateBp,
    coupon && { code: coupon.code, percentage: coupon.discountPercentage, category: coupon.category },
  );

  if (priced.netMinor > MAX_MINOR || priced.totalMinor > MAX_MINOR) {
    throw new DomainError('order_too_large', 'This order is too large to place in one go. Split it into smaller orders.');
  }

  return {
    customer,
    currency,
    deliveryCountry: customer.deliveryCountry,
    vatRateBp,
    coupon,
    lines: priced.lines.map((p, i) => ({
      ...p,
      reservedQuantity: lines[i].reservedQuantity,
      backorderedQuantity: lines[i].backorderedQuantity,
    })),
    totals: {
      netMinor: priced.netMinor,
      discountMinor: priced.discountMinor,
      vatMinor: priced.vatMinor,
      totalMinor: priced.totalMinor,
    },
  };
}

/** One of the customer's own coupons, not expired and not used (plan E1, E3, E4). */
async function findUsableCoupon(manager: EntityManager, customer: Customer, rawCode: string): Promise<Coupon> {
  const code = rawCode.trim().toUpperCase();
  const coupon = await manager.getRepository(Coupon).findOneBy({ customerId: customer.id, code });
  if (!coupon) {
    throw new DomainError('coupon_not_found', `${code} is not one of your coupons.`);
  }
  if (coupon.expired) {
    throw new DomainError('coupon_expired', `Coupon ${code} has expired.`);
  }
  if (coupon.usedByOrderId) {
    const order = await manager.getRepository(Order).findOneBy({ id: coupon.usedByOrderId });
    throw new DomainError('coupon_used', `Coupon ${code} was already used on order #${order?.number}.`, 422, {
      orderNumber: order?.number,
    });
  }
  return coupon;
}
