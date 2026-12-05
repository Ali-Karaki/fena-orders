import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * A stored response for an `Idempotency-Key` (plan H6). Inserted in the same
 * transaction as the write it guards; the primary key makes a second insert fail,
 * so two instances can never both act on one key.
 */
@Entity('idempotency_keys')
export class IdempotencyKey {
  /** What the key guards, e.g. `create_order` or `pay:<order id>`. */
  @PrimaryColumn('text')
  scope: string;

  @PrimaryColumn('text')
  key: string;

  /** Hash of the request body: the same key with a different body is refused. */
  @Column('text', { name: 'request_hash' })
  requestHash: string;

  @Column('int', { name: 'response_status' })
  responseStatus: number;

  @Column('jsonb', { name: 'response_body' })
  responseBody: unknown;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
