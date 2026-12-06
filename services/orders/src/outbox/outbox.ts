import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { OutboxMessage, type OutboxKind } from './outbox-message.entity.js';

/** Events Orders publishes for other services (plan B4). */
export type OrderEventName = 'OrderCreated' | 'OrderPaid' | 'OrderCancelled' | 'OrderRefunded';
/** Orders' own background work. */
export type OrderJobName = 'ProcessRefund';

/**
 * Records a message in the caller's transaction: it is sent if and only if the change commits.
 * The relay in the worker publishes it later.
 */
export async function addToOutbox(
  manager: EntityManager,
  kind: OutboxKind,
  name: OrderEventName | OrderJobName,
  payload: Record<string, unknown>,
): Promise<string> {
  const id = randomUUID();
  await manager.insert(OutboxMessage, { id, kind, name, payload, publishedAt: null });
  return id;
}
