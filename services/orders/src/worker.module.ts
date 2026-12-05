import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module.js';

/** The background process: no HTTP port. Outbox relay, jobs and sweeps are added in later steps. */
@Module({
  imports: [AppConfigModule],
})
export class WorkerModule {}
