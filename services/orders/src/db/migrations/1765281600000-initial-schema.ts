import type { MigrationInterface, QueryRunner } from 'typeorm';
import {
  CANCEL_REASONS,
  CATEGORIES,
  COUNTRIES,
  CURRENCIES,
  ORDER_STATUSES,
  PAYMENT_OUTCOMES,
  PAYMENT_STATUSES,
  sqlList,
} from '../../domain/types.js';

/**
 * The whole schema. Rules that must hold whatever the code does are CHECK constraints,
 * so a bug shows up as a failed write, not as bad data.
 */
export class InitialSchema1765281600000 implements MigrationInterface {
  name = 'InitialSchema1765281600000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE customers (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        email text NOT NULL CHECK (email = lower(email)),
        delivery_country text NOT NULL CHECK (delivery_country IN (${sqlList(COUNTRIES)})),
        order_currency text NOT NULL CHECK (order_currency IN (${sqlList(CURRENCIES)})),
        completed_orders_count int NOT NULL DEFAULT 0 CHECK (completed_orders_count >= 0),
        abandoned_orders_count int NOT NULL DEFAULT 0 CHECK (abandoned_orders_count >= 0)
      );
      CREATE UNIQUE INDEX customers_email_key ON customers (email);

      CREATE TABLE products (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        short_description text NOT NULL,
        in_stock int NOT NULL CHECK (in_stock >= 0),
        allow_selling_when_out_of_stock boolean NOT NULL,
        category text CHECK (category IN (${sqlList(CATEGORIES)})),
        price_gbp_minor int CHECK (price_gbp_minor > 0),
        price_eur_minor int CHECK (price_eur_minor > 0)
      );

      CREATE TABLE orders (
        id uuid PRIMARY KEY,
        number int GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
        customer_id uuid NOT NULL REFERENCES customers (id),
        customer_email text NOT NULL,
        delivery_country text NOT NULL CHECK (delivery_country IN (${sqlList(COUNTRIES)})),
        currency text NOT NULL CHECK (currency IN (${sqlList(CURRENCIES)})),
        vat_rate_bp int NOT NULL CHECK (vat_rate_bp BETWEEN 0 AND 10000),
        coupon_id uuid,
        coupon_code text,
        coupon_percentage int CHECK (coupon_percentage BETWEEN 1 AND 100),
        coupon_category text CHECK (coupon_category IN (${sqlList(CATEGORIES)})),
        net_minor int NOT NULL CHECK (net_minor >= 0),
        discount_minor int NOT NULL CHECK (discount_minor BETWEEN 0 AND net_minor),
        vat_minor int NOT NULL CHECK (vat_minor >= 0),
        total_minor int NOT NULL CHECK (total_minor = net_minor - discount_minor + vat_minor),
        status text NOT NULL CHECK (status IN (${sqlList(ORDER_STATUSES)})),
        payment_status text NOT NULL CHECK (payment_status IN (${sqlList(PAYMENT_STATUSES)})),
        cancel_reason text CHECK (cancel_reason IN (${sqlList(CANCEL_REASONS)})),
        failed_payment_count int NOT NULL DEFAULT 0 CHECK (failed_payment_count BETWEEN 0 AND 3),
        expires_at timestamptz NOT NULL,
        paid_at timestamptz,
        cancelled_at timestamptz,
        refund_requested_at timestamptz,
        refunded_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        -- The status pairs allowed by the status table (plan G3).
        CONSTRAINT orders_status_pair CHECK (
          (status = 'pending_payment' AND payment_status IN ('pending', 'failed')) OR
          (status = 'confirmed' AND payment_status IN ('paid', 'refund_pending', 'refund_failed')) OR
          (status = 'cancelled' AND payment_status IN ('expired', 'failed', 'cancelled')) OR
          (status = 'refunded' AND payment_status = 'refunded')
        ),
        CONSTRAINT orders_cancel_reason CHECK ((status = 'cancelled') = (cancel_reason IS NOT NULL)),
        CONSTRAINT orders_paid_at CHECK ((status IN ('confirmed', 'refunded')) = (paid_at IS NOT NULL)),
        CONSTRAINT orders_coupon_all_or_none CHECK (
          (coupon_id IS NULL) = (coupon_code IS NULL) AND (coupon_id IS NULL) = (coupon_percentage IS NULL)
        )
      );
      CREATE INDEX orders_customer_created ON orders (customer_id, created_at DESC);
      -- The expiry sweep (plan H1) and the stale-refund re-queue (plan H3) read only these rows.
      CREATE INDEX orders_pending_expiry ON orders (expires_at) WHERE status = 'pending_payment';
      CREATE INDEX orders_refund_pending ON orders (refund_requested_at) WHERE payment_status = 'refund_pending';

      CREATE TABLE customer_coupons (
        id uuid PRIMARY KEY,
        customer_id uuid NOT NULL REFERENCES customers (id),
        code text NOT NULL CHECK (code = upper(code)),
        expired boolean NOT NULL,
        discount_percentage int NOT NULL CHECK (discount_percentage BETWEEN 1 AND 100),
        category text CHECK (category IN (${sqlList(CATEGORIES)})),
        -- Single-use (plan E4): set when an order carrying the coupon is paid.
        used_by_order_id uuid UNIQUE REFERENCES orders (id),
        used_at timestamptz,
        UNIQUE (customer_id, code),
        CHECK ((used_by_order_id IS NULL) = (used_at IS NULL))
      );
      ALTER TABLE orders ADD CONSTRAINT orders_coupon_fk FOREIGN KEY (coupon_id) REFERENCES customer_coupons (id);

      CREATE TABLE order_lines (
        id uuid PRIMARY KEY,
        order_id uuid NOT NULL REFERENCES orders (id),
        position int NOT NULL CHECK (position >= 0),
        product_id uuid NOT NULL REFERENCES products (id),
        product_name text NOT NULL,
        category text CHECK (category IN (${sqlList(CATEGORIES)})),
        unit_price_minor int NOT NULL CHECK (unit_price_minor > 0),
        quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 99),
        backordered_quantity int NOT NULL DEFAULT 0 CHECK (backordered_quantity BETWEEN 0 AND quantity),
        net_minor int NOT NULL CHECK (net_minor = unit_price_minor * quantity),
        discount_minor int NOT NULL CHECK (discount_minor BETWEEN 0 AND net_minor),
        vat_minor int NOT NULL CHECK (vat_minor >= 0),
        total_minor int NOT NULL CHECK (total_minor = net_minor - discount_minor + vat_minor),
        UNIQUE (order_id, position),
        UNIQUE (order_id, product_id)
      );

      CREATE TABLE payment_attempts (
        id uuid PRIMARY KEY,
        order_id uuid NOT NULL REFERENCES orders (id),
        outcome text NOT NULL CHECK (outcome IN (${sqlList(PAYMENT_OUTCOMES)})),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX payment_attempts_order ON payment_attempts (order_id, created_at);

      CREATE TABLE idempotency_keys (
        scope text NOT NULL,
        key text NOT NULL,
        request_hash text NOT NULL,
        response_status int NOT NULL,
        response_body jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (scope, key)
      );

      CREATE TABLE outbox (
        id uuid PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('event', 'job')),
        name text NOT NULL,
        payload jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        published_at timestamptz
      );
      CREATE INDEX outbox_unsent ON outbox (created_at) WHERE published_at IS NULL;

      CREATE TABLE simulation_settings (
        name text PRIMARY KEY,
        enabled boolean NOT NULL
      );
      INSERT INTO simulation_settings (name, enabled) VALUES ('refund_fail', false);
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE simulation_settings, outbox, idempotency_keys, payment_attempts, order_lines;
      ALTER TABLE orders DROP CONSTRAINT orders_coupon_fk;
      DROP TABLE customer_coupons, orders, products, customers;
    `);
  }
}
