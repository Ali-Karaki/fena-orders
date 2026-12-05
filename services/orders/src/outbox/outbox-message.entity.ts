import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

export type OutboxKind = 'event' | 'job';

/**
 * A message written in the same transaction as the change it describes (plan decision 4).
 * The relay publishes unsent rows to BullMQ and stamps `publishedAt`; the job id is the row id,
 * so publishing the same row twice creates one job.
 */
@Entity('outbox')
export class OutboxMessage {
  @PrimaryColumn('uuid')
  id: string;

  /** `event` for other services (OrderPaid...), `job` for Orders' own work (process refund). */
  @Column('text')
  kind: OutboxKind;

  @Column('text')
  name: string;

  @Column('jsonb')
  payload: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column('timestamptz', { name: 'published_at', nullable: true })
  publishedAt: Date | null;
}
