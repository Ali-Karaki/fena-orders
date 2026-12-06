import { Body, Controller, Headers, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { IsIn } from 'class-validator';
import type { Response } from 'express';
import { PAYMENT_OUTCOMES, type PaymentOutcome } from '../domain/types.js';
import { requireKey } from '../idempotency/idempotency.service.js';
import { reply } from '../orders/orders.controller.js';
import { PaymentsService, type PaymentResponse } from './payments.service.js';

class PaymentRequest {
  /** The simulation: which way this attempt goes. */
  @IsIn(PAYMENT_OUTCOMES)
  outcome: PaymentOutcome;
}

@Controller('orders/:id/payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** One payment attempt. Needs an Idempotency-Key; the UI makes a new one per attempt. */
  @Post()
  @HttpCode(200)
  async pay(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: PaymentRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentResponse> {
    return reply(res, await this.payments.pay(id, body.outcome, requireKey(key)));
  }
}
