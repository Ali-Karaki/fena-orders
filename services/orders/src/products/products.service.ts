import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { Category, Currency } from '../domain/types.js';
import { Product } from './product.entity.js';

/** Below this many units, the catalogue says "only N left". */
export const LOW_STOCK = 5;

export type Availability = 'in_stock' | 'low_stock' | 'backorder' | 'sold_out';

export interface ProductView {
  id: string;
  name: string;
  shortDescription: string;
  category: Category;
  currency: Currency;
  priceMinor: number;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  availability: Availability;
}

export function priceIn(product: Product, currency: Currency): number | null {
  return currency === 'GBP' ? product.priceGbpMinor : product.priceEurMinor;
}

export function availabilityOf(p: Pick<Product, 'inStock' | 'allowSellingWhenOutOfStock'>): Availability {
  if (p.inStock === 0) return p.allowSellingWhenOutOfStock ? 'backorder' : 'sold_out';
  return p.inStock < LOW_STOCK ? 'low_stock' : 'in_stock';
}

@Injectable()
export class ProductsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** The catalogue in one currency: products without a price in it are left out (plan C4). */
  async list(currency: Currency): Promise<ProductView[]> {
    const column = currency === 'GBP' ? 'price_gbp_minor' : 'price_eur_minor';
    const products = await this.db
      .getRepository(Product)
      .createQueryBuilder('p')
      .where(`p.${column} IS NOT NULL`)
      .orderBy('p.category', 'ASC', 'NULLS LAST')
      .addOrderBy('p.name', 'ASC')
      .getMany();
    return products.map((p) => ({
      id: p.id,
      name: p.name,
      shortDescription: p.shortDescription,
      category: p.category,
      currency,
      priceMinor: priceIn(p, currency)!,
      inStock: p.inStock,
      allowSellingWhenOutOfStock: p.allowSellingWhenOutOfStock,
      availability: availabilityOf(p),
    }));
  }
}
