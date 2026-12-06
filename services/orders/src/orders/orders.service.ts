import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { CustomersService } from '../customers/customers.service.js';
import type { OrderRequest } from './dto.js';
import { draftOrder } from './order-draft.js';
import { toQuoteView, type QuoteView } from './quote.view.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly customers: CustomersService,
  ) {}

  /** What the order would cost now, with every rule checked, without saving or reserving anything. */
  async quote(request: OrderRequest): Promise<QuoteView> {
    const customer = await this.customers.findByEmail(this.db.manager, request.email);
    return toQuoteView(await draftOrder(this.db.manager, customer, request, false));
  }
}
