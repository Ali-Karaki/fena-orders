import { Body, Controller, Get, Put } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { SimulationService } from './simulation.service.js';

class SwitchRequest {
  @IsBoolean()
  enabled: boolean;
}

/** The Simulation page's switches owned by Orders. The email switch belongs to the Notifications stub. */
@Controller('simulation')
export class SimulationController {
  constructor(private readonly simulation: SimulationService) {}

  @Get()
  get() {
    return this.simulation.get();
  }

  /** While on, every refund attempt fails: retries, then `refund_failed`. */
  @Put('refund-fail')
  setRefundFail(@Body() body: SwitchRequest) {
    return this.simulation.setRefundFail(body.enabled);
  }
}
