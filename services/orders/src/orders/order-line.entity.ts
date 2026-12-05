import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { Category } from '../domain/types.js';
import type { Order } from './order.entity.js';

/** One product on an order, priced and frozen at creation. Amounts in minor units. */
@Entity('order_lines')
export class OrderLine {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'order_id' })
  orderId: string;

  @ManyToOne('Order', 'lines')
  @JoinColumn({ name: 'order_id' })
  order?: Order;

  @Column('int')
  position: number;

  @Column('uuid', { name: 'product_id' })
  productId: string;

  @Column('text', { name: 'product_name' })
  productName: string;

  @Column('text', { nullable: true })
  category: Category;

  @Column('int', { name: 'unit_price_minor' })
  unitPriceMinor: number;

  @Column('int')
  quantity: number;

  /** The part of the quantity that was not in stock (plan F2). Never reserved. */
  @Column('int', { name: 'backordered_quantity', default: 0 })
  backorderedQuantity: number;

  @Column('int', { name: 'net_minor' })
  netMinor: number;

  @Column('int', { name: 'discount_minor' })
  discountMinor: number;

  @Column('int', { name: 'vat_minor' })
  vatMinor: number;

  @Column('int', { name: 'total_minor' })
  totalMinor: number;
}
