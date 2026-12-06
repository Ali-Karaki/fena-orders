import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { AppConfigModule } from './config/config.module.js';
import { CustomersController } from './customers/customers.controller.js';
import { CustomersService } from './customers/customers.service.js';
import { DatabaseModule } from './db/database.module.js';
import { HealthController } from './health/health.controller.js';
import { IdempotencyService } from './idempotency/idempotency.service.js';
import { OrdersController } from './orders/orders.controller.js';
import { OrdersService } from './orders/orders.service.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentsService } from './payments/payments.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';
import { RefundsService } from './refunds/refunds.service.js';
import { SimulationController } from './simulation/simulation.controller.js';
import { SimulationService } from './simulation/simulation.service.js';

/** The HTTP process. Holds no state in memory, so any number of instances can run. */
@Module({
  imports: [AppConfigModule, DatabaseModule, TerminusModule],
  controllers: [HealthController, ProductsController, CustomersController, OrdersController, PaymentsController, SimulationController],
  providers: [ProductsService, CustomersService, OrdersService, IdempotencyService, PaymentsService, RefundsService, SimulationService],
})
export class ApiModule {}
