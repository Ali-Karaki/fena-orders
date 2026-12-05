import { Controller, Get, Query } from '@nestjs/common';
import { IsEmail } from 'class-validator';
import { CustomersService, type CustomerView } from './customers.service.js';

class LookupQuery {
  @IsEmail()
  email: string;
}

/**
 * Email lookup stands in for login (plan C1): anyone who knows an email can see that customer's
 * orders and coupons. Production would use real authentication.
 */
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get('lookup')
  lookup(@Query() query: LookupQuery): Promise<CustomerView> {
    return this.customers.lookup(query.email);
  }
}
