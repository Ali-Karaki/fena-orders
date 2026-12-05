import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { Category } from '../domain/types.js';

/**
 * Orders' local copy of a product (owned by the Products service in production).
 * Catalogue fields are read-only here; `inStock` is reserved and released locally
 * under row locks (plan B1, F1-F3). Prices are minor units, ex VAT; a missing price
 * means the product is not sold in that currency (plan C4).
 */
@Entity('products')
export class Product {
  @PrimaryColumn('uuid')
  id: string;

  @Column('text')
  name: string;

  @Column('text', { name: 'short_description' })
  shortDescription: string;

  @Column('int', { name: 'in_stock' })
  inStock: number;

  @Column('boolean', { name: 'allow_selling_when_out_of_stock' })
  allowSellingWhenOutOfStock: boolean;

  @Column('text', { nullable: true })
  category: Category;

  @Column('int', { name: 'price_gbp_minor', nullable: true })
  priceGbpMinor: number | null;

  @Column('int', { name: 'price_eur_minor', nullable: true })
  priceEurMinor: number | null;
}
