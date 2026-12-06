import 'reflect-metadata';
import { getQueueToken } from '@nestjs/bullmq';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { EVENT_QUEUES, ORDERS_JOBS_QUEUE } from '../../src/queue/queues.js';
import { WorkerModule } from '../../src/worker.module.js';

export interface TestWorker {
  module: TestingModule;
  get<T>(type: new (...args: never[]) => T): T;
  queue(name: string): Queue;
  /** Empties every queue. */
  clearQueues(): Promise<void>;
  close(): Promise<void>;
}

/**
 * The real worker module, compiled but not started: its timers stay off and tests call the
 * services by hand. `override` can swap a provider, e.g. a queue that cannot reach Redis.
 */
export async function startWorker(override?: { token: unknown; value: unknown }): Promise<TestWorker> {
  let builder = Test.createTestingModule({ imports: [WorkerModule] });
  if (override) builder = builder.overrideProvider(override.token).useValue(override.value);
  const module = await builder.compile();
  const queue = (name: string) => module.get<Queue>(getQueueToken(name), { strict: false });
  return {
    module,
    get: (type) => module.get(type, { strict: false }),
    queue,
    clearQueues: async () => {
      for (const name of [ORDERS_JOBS_QUEUE, ...EVENT_QUEUES]) await queue(name).obliterate({ force: true });
    },
    close: () => module.close(),
  };
}
