import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthCheckService) {}

  /** Liveness for now; Postgres and Redis checks are added with those connections. */
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([]);
  }
}
