import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { OrderRequest } from './dto.js';
import { OrdersService } from './orders.service.js';
import type { QuoteView } from './quote.view.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** The review step: prices, VAT, discount and stock for a basket, nothing saved. */
  @Post('quote')
  @HttpCode(200)
  quote(@Body() body: OrderRequest): Promise<QuoteView> {
    return this.orders.quote(body);
  }
}
