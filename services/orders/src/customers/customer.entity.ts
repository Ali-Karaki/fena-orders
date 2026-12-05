import { Column, Entity, OneToMany, PrimaryColumn } from 'typeorm';
import type { Country, Currency } from '../domain/types.js';
import { Coupon } from './coupon.entity.js';

/**
 * Orders' local copy of a customer (owned by the Customers service in production).
 * Profile fields are read-only here; the two counters are updated in the same
 * transaction as the order change that moves them (plan B3, G5, G6).
 */
@Entity('customers')
export class Customer {
  @PrimaryColumn('uuid')
  id: string;

  @Column('text')
  name: string;

  /** Stored lower-case; looked up case-insensitively. */
  @Column('text')
  email: string;

  @Column('text', { name: 'delivery_country' })
  deliveryCountry: Country;

  @Column('text', { name: 'order_currency' })
  orderCurrency: Currency;

  @Column('int', { name: 'completed_orders_count', default: 0 })
  completedOrdersCount: number;

  @Column('int', { name: 'abandoned_orders_count', default: 0 })
  abandonedOrdersCount: number;

  @OneToMany(() => Coupon, (c) => c.customer)
  coupons?: Coupon[];
}
