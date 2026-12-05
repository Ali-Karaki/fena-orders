import { Column, CreateDateColumn, Entity, OneToMany, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type {
  CancelReason,
  Category,
  Country,
  Currency,
  OrderStatus,
  PaymentStatus,
} from '../domain/types.js';
import { OrderLine } from './order-line.entity.js';

/**
 * An order. Everything that prices it is copied on at creation and never changes
 * afterwards (plan D4): currency, country, VAT rate, coupon and the lines' prices.
 */
@Entity('orders')
export class Order {
  @PrimaryColumn('uuid')
  id: string;

  /** Short number shown to people ("#1042"). */
  @Column({ type: 'int', insert: false, update: false })
  number: number;

  @Column('uuid', { name: 'customer_id' })
  customerId: string;

  @Column('text', { name: 'customer_email' })
  customerEmail: string;

  @Column('text', { name: 'delivery_country' })
  deliveryCountry: Country;

  @Column('text')
  currency: Currency;

  /** VAT rate in basis points: 2000 = 20%. */
  @Column('int', { name: 'vat_rate_bp' })
  vatRateBp: number;

  @Column('uuid', { name: 'coupon_id', nullable: true })
  couponId: string | null;

  @Column('text', { name: 'coupon_code', nullable: true })
  couponCode: string | null;

  @Column('int', { name: 'coupon_percentage', nullable: true })
  couponPercentage: number | null;

  @Column('text', { name: 'coupon_category', nullable: true })
  couponCategory: Category;

  @Column('int', { name: 'net_minor' })
  netMinor: number;

  @Column('int', { name: 'discount_minor' })
  discountMinor: number;

  @Column('int', { name: 'vat_minor' })
  vatMinor: number;

  @Column('int', { name: 'total_minor' })
  totalMinor: number;

  @Column('text')
  status: OrderStatus;

  @Column('text', { name: 'payment_status' })
  paymentStatus: PaymentStatus;

  @Column('text', { name: 'cancel_reason', nullable: true })
  cancelReason: CancelReason | null;

  @Column('int', { name: 'failed_payment_count', default: 0 })
  failedPaymentCount: number;

  @Column('timestamptz', { name: 'expires_at' })
  expiresAt: Date;

  @Column('timestamptz', { name: 'paid_at', nullable: true })
  paidAt: Date | null;

  @Column('timestamptz', { name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column('timestamptz', { name: 'refund_requested_at', nullable: true })
  refundRequestedAt: Date | null;

  @Column('timestamptz', { name: 'refunded_at', nullable: true })
  refundedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => OrderLine, (l) => l.order, { cascade: ['insert'] })
  lines?: OrderLine[];
}
