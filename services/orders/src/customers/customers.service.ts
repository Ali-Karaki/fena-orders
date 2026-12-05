import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { DomainError } from '../domain/errors.js';
import type { Category, Country, Currency } from '../domain/types.js';
import { Customer } from './customer.entity.js';

export interface CouponView {
  code: string;
  discountPercentage: number;
  category: Category;
  expired: boolean;
  used: boolean;
  /** Can be put on a new order now. */
  usable: boolean;
}

export interface CustomerView {
  id: string;
  name: string;
  email: string;
  deliveryCountry: Country;
  orderCurrency: Currency;
  completedOrdersCount: number;
  abandonedOrdersCount: number;
  coupons: CouponView[];
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function unknownCustomer(): DomainError {
  return new DomainError(
    'customer_not_found',
    'We could not find a customer with that email address, so an order cannot be placed.',
    404,
  );
}

@Injectable()
export class CustomersService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  /** Finds a customer by email; with `lock`, takes the row lock the lock order starts with (plan H8). */
  async findByEmail(manager: EntityManager, email: string, lock = false): Promise<Customer> {
    const query = manager
      .getRepository(Customer)
      .createQueryBuilder('c')
      .where('c.email = :email', { email: normaliseEmail(email) });
    if (lock) query.setLock('pessimistic_write');
    const customer = await query.getOne();
    if (!customer) throw unknownCustomer();
    return customer;
  }

  async lookup(email: string): Promise<CustomerView> {
    const found = await this.findByEmail(this.db.manager, email);
    const customer = await this.db.getRepository(Customer).findOneOrFail({
      where: { id: found.id },
      relations: { coupons: true },
      order: { coupons: { code: 'ASC' } },
    });
    return {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      deliveryCountry: customer.deliveryCountry,
      orderCurrency: customer.orderCurrency,
      completedOrdersCount: customer.completedOrdersCount,
      abandonedOrdersCount: customer.abandonedOrdersCount,
      coupons: (customer.coupons ?? []).map((c) => ({
        code: c.code,
        discountPercentage: c.discountPercentage,
        category: c.category,
        expired: c.expired,
        used: c.usedByOrderId !== null,
        usable: !c.expired && c.usedByOrderId === null,
      })),
    };
  }
}
