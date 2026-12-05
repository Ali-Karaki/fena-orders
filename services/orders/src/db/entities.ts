import { Coupon } from '../customers/coupon.entity.js';
import { Customer } from '../customers/customer.entity.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.entity.js';
import { OrderLine } from '../orders/order-line.entity.js';
import { Order } from '../orders/order.entity.js';
import { PaymentAttempt } from '../orders/payment-attempt.entity.js';
import { OutboxMessage } from '../outbox/outbox-message.entity.js';
import { Product } from '../products/product.entity.js';
import { SimulationSetting } from '../simulation/simulation-setting.entity.js';

export const ENTITIES = [
  Customer,
  Coupon,
  Product,
  Order,
  OrderLine,
  PaymentAttempt,
  IdempotencyKey,
  OutboxMessage,
  SimulationSetting,
];
