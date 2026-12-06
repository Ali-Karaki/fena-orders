import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { DomainError } from '../domain/errors.js';
import { IdempotencyKey } from './idempotency-key.entity.js';

export interface StoredResponse<T> {
  status: number;
  body: T;
  replayed: boolean;
}

class AlreadyStored extends Error {}

/** JSON with object keys sorted, so the same body always hashes the same. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function requireKey(key: string | undefined): string {
  if (!key || key.length > 200) {
    throw new DomainError('idempotency_key_required', 'Send an Idempotency-Key header (up to 200 characters).', 422);
  }
  return key;
}

/**
 * Runs `work` at most once per (scope, key) across every API instance (plan H6).
 *
 * The key row is inserted first, inside the same transaction as the work. A second request
 * with the same key blocks on that insert until the first commits, then finds the row and gets
 * the stored response. If the work fails, the transaction rolls back with the key, so a retry
 * runs again. The same key with a different body is refused.
 */
@Injectable()
export class IdempotencyService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async run<T>(
    scope: string,
    key: string,
    request: unknown,
    work: (manager: EntityManager) => Promise<{ status: number; body: T }>,
  ): Promise<StoredResponse<T>> {
    const requestHash = createHash('sha256').update(canonical(request)).digest('hex');
    try {
      return await this.db.transaction(async (m) => {
        const inserted: unknown[] = await m.query(
          `INSERT INTO idempotency_keys (scope, key, request_hash, response_status, response_body)
           VALUES ($1, $2, $3, 0, 'null') ON CONFLICT DO NOTHING RETURNING key`,
          [scope, key, requestHash],
        );
        if (inserted.length === 0) throw new AlreadyStored();
        const result = await work(m);
        await m.update(IdempotencyKey, { scope, key }, { responseStatus: result.status, responseBody: result.body as object });
        return { ...result, replayed: false };
      });
    } catch (e) {
      if (!(e instanceof AlreadyStored)) throw e;
    }
    const stored = await this.db.getRepository(IdempotencyKey).findOneByOrFail({ scope, key });
    if (stored.requestHash !== requestHash) {
      throw new DomainError(
        'idempotency_key_reused',
        'This Idempotency-Key was already used for a different request.',
        422,
      );
    }
    return { status: stored.responseStatus, body: stored.responseBody as T, replayed: true };
  }
}
