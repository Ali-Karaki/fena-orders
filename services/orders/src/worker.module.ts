import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module.js';
import { DatabaseModule } from './db/database.module.js';
import { ExpirySweepService } from './expiry/expiry-sweep.service.js';
import { RetentionService } from './maintenance/retention.service.js';
import { OutboxRelayService } from './outbox/outbox-relay.service.js';
import { QueueModule } from './queue/queue.module.js';
import { RefundRecoveryService } from './refunds/refund-recovery.service.js';
import { RefundProcessor } from './refunds/refund.processor.js';

/** The background process: no HTTP port. Any number can run side by side. */
@Module({
  imports: [AppConfigModule, DatabaseModule, QueueModule],
  providers: [ExpirySweepService, OutboxRelayService, RefundProcessor, RefundRecoveryService, RetentionService],
})
export class WorkerModule {}
