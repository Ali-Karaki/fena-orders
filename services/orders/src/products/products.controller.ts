import { Controller, Get, Query } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { CURRENCIES, type Currency } from '../domain/types.js';
import { ProductsService, type ProductView } from './products.service.js';

class ListProductsQuery {
  @IsIn(CURRENCIES)
  currency: Currency;
}

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(@Query() query: ListProductsQuery): Promise<ProductView[]> {
    return this.products.list(query.currency);
  }
}
