import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { IsEmail } from 'class-validator';
import type { Response } from 'express';
import { requireKey, type StoredResponse } from '../idempotency/idempotency.service.js';
import { OrderRequest } from './dto.js';
import type { OrderView } from './order.view.js';
import { OrdersService } from './orders.service.js';
import type { QuoteView } from './quote.view.js';

class ListOrdersQuery {
  @IsEmail()
  email: string;
}

/** Sends a stored response; a replay is marked so clients and tests can tell. */
export function reply<T>(res: Response, result: StoredResponse<T>): T {
  res.status(result.status);
  if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
  return result.body;
}

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** The review step: prices, VAT, discount and stock for a basket, nothing saved. */
  @Post('quote')
  @HttpCode(200)
  quote(@Body() body: OrderRequest): Promise<QuoteView> {
    return this.orders.quote(body);
  }

  /** Places an order. Needs an Idempotency-Key: retrying with the same key returns the same order. */
  @Post()
  async create(
    @Body() body: OrderRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderView> {
    return reply(res, await this.orders.create(body, requireKey(key)));
  }

  @Get()
  list(@Query() query: ListOrdersQuery): Promise<OrderView[]> {
    return this.orders.list(query.email);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<OrderView> {
    return this.orders.get(id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', new ParseUUIDPipe()) id: string): Promise<OrderView> {
    return this.orders.cancel(id);
  }
}
