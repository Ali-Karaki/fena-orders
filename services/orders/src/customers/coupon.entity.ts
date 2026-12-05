import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { Category } from '../domain/types.js';
import type { Customer } from './customer.entity.js';

/**
 * One of a customer's discount coupons (Orders' local copy). Single-use: used up when
 * an order that carries it is paid (plan E4); `usedByOrderId` records which one.
 */
@Entity('customer_coupons')
export class Coupon {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'customer_id' })
  customerId: string;

  @ManyToOne('Customer', 'coupons')
  @JoinColumn({ name: 'customer_id' })
  customer?: Customer;

  @Column('text')
  code: string;

  @Column('boolean')
  expired: boolean;

  /** Whole number, 1 to 100 (plan E6). */
  @Column('int', { name: 'discount_percentage' })
  discountPercentage: number;

  @Column('text', { nullable: true })
  category: Category;

  @Column('uuid', { name: 'used_by_order_id', nullable: true })
  usedByOrderId: string | null;

  @Column('timestamptz', { name: 'used_at', nullable: true })
  usedAt: Date | null;
}
