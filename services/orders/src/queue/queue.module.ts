import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { EVENT_QUEUES, ORDERS_JOBS_QUEUE, QUEUE_PREFIX, redisConnection } from './queues.js';

/** BullMQ on the one Redis. Only the worker uses it: the API writes to the outbox, never to Redis. */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        connection: redisConnection(config.get('REDIS_URL', { infer: true })),
        prefix: QUEUE_PREFIX,
      }),
    }),
    BullModule.registerQueue({ name: ORDERS_JOBS_QUEUE }, ...EVENT_QUEUES.map((name) => ({ name }))),
  ],
  exports: [BullModule],
})
export class QueueModule {}
