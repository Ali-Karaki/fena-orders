import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { AppConfigModule } from './config/config.module.js';
import { HealthController } from './health/health.controller.js';

/** The HTTP process. Holds no state in memory, so any number of instances can run. */
@Module({
  imports: [AppConfigModule, TerminusModule],
  controllers: [HealthController],
})
export class ApiModule {}
