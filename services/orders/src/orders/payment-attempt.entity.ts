import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { PaymentOutcome } from '../domain/types.js';

/** One simulated payment attempt on an order (plan G1). */
@Entity('payment_attempts')
export class PaymentAttempt {
  @PrimaryColumn('uuid')
  id: string;

  @Column('uuid', { name: 'order_id' })
  orderId: string;

  @Column('text')
  outcome: PaymentOutcome;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
