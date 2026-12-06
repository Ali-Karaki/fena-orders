import { getQueueToken } from '@nestjs/bullmq';
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import type { DataSource } from 'typeorm';
import type { Env } from '../config/env.js';
import {
  EVENT_JOB_OPTIONS,
  EVENT_QUEUES,
  INTERNAL_JOB_OPTIONS,
  ORDERS_JOBS_QUEUE,
  type OrderEventJob,
} from '../queue/queues.js';
import { Periodic } from '../worker/periodic.js';
import type { OutboxKind } from './outbox-message.entity.js';

interface OutboxRow {
  id: string;
  kind: OutboxKind;
  name: string;
  payload: Record<string, unknown>;
  created_at: Date;
}

/** Gives up on a Redis call after this long, so a dead Redis never holds the outbox rows locked. */
const PUBLISH_TIMEOUT_MS = 5000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e: unknown) => (clearTimeout(timer), reject(e)),
    );
  });
}

/**
 * Moves committed outbox rows into BullMQ (plan decision 4, H4). Each batch is claimed with
 * FOR UPDATE SKIP LOCKED, so workers never publish the same row at the same time. A row is
 * marked published only after Redis accepted it; if Redis is down the transaction rolls back
 * and the rows wait for the next run. The job id is the row id, so a row published twice
 * (a crash between Redis and the commit) is still one job.
 */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelayService.name);
  private readonly periodic: Periodic;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly moduleRef: ModuleRef,
    config: ConfigService<Env, true>,
  ) {
    this.periodic = new Periodic('OutboxRelay', config.get('OUTBOX_RELAY_INTERVAL_MS', { infer: true }), () =>
      this.drain(),
    );
  }

  onApplicationBootstrap(): void {
    this.periodic.start();
  }

  onApplicationShutdown(): Promise<void> {
    return this.periodic.stop();
  }

  private queue(name: string): Queue {
    return this.moduleRef.get<Queue>(getQueueToken(name), { strict: false });
  }

  /** Publishes batches until none is left; returns how many rows were published. */
  async drain(batchSize = 100): Promise<number> {
    let total = 0;
    for (;;) {
      const n = await this.publishBatch(batchSize);
      total += n;
      if (n < batchSize) return total;
    }
  }

  async publishBatch(batchSize = 100): Promise<number> {
    const published = await this.db.transaction(async (m) => {
      const rows: OutboxRow[] = await m.query(
        `SELECT id, kind, name, payload, created_at FROM outbox
         WHERE published_at IS NULL ORDER BY created_at, id LIMIT $1 FOR UPDATE SKIP LOCKED`,
        [batchSize],
      );
      for (const row of rows) {
        await withTimeout(this.publish(row), PUBLISH_TIMEOUT_MS);
      }
      if (rows.length > 0) {
        await m.query('UPDATE outbox SET published_at = now() WHERE id = ANY($1)', [rows.map((r) => r.id)]);
      }
      return rows.length;
    });
    if (published > 0) this.logger.log(`Published ${published} outbox message(s)`);
    return published;
  }

  private async publish(row: OutboxRow): Promise<void> {
    if (row.kind === 'job') {
      await this.queue(ORDERS_JOBS_QUEUE).add(row.name, row.payload, { ...INTERNAL_JOB_OPTIONS, jobId: row.id });
      return;
    }
    const job: OrderEventJob = {
      eventId: row.id,
      name: row.name,
      occurredAt: row.created_at.toISOString(),
      payload: row.payload,
    };
    for (const name of EVENT_QUEUES) {
      await this.queue(name).add(row.name, job, { ...EVENT_JOB_OPTIONS, jobId: row.id });
    }
  }
}
