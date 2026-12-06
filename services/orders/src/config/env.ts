import { plainToInstance } from 'class-transformer';
import { IsInt, IsString, Max, Min, validateSync } from 'class-validator';

/**
 * Every setting the Orders service reads from the environment, checked once at startup.
 * Explicit property types are needed: implicit conversion reads them from decorator metadata.
 */
export class Env {
  @IsInt()
  @Min(1)
  @Max(65535)
  API_PORT: number = 4100;

  @IsString()
  DATABASE_URL: string = 'postgres://orders:orders@localhost:15432/orders';

  /** How long an unpaid order holds its stock before it expires (plan H2; the brief says 10 minutes). */
  @IsInt()
  @Min(1)
  ORDER_EXPIRY_SECONDS: number = 600;

  /** How often each worker looks for expired orders (plan H7). Payment refuses on time anyway. */
  @IsInt()
  @Min(100)
  EXPIRY_SWEEP_INTERVAL_MS: number = 5000;

  @IsString()
  REDIS_URL: string = 'redis://localhost:16379';

  /** How often each worker moves new outbox rows to the queue. */
  @IsInt()
  @Min(50)
  OUTBOX_RELAY_INTERVAL_MS: number = 500;

  /** A refund still pending after this long, untouched, gets its job queued again (plan H3). */
  @IsInt()
  @Min(1)
  REFUND_STALE_SECONDS: number = 600;

  @IsInt()
  @Min(100)
  REFUND_RECOVERY_INTERVAL_MS: number = 60_000;
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { enableImplicitConversion: true });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    const details = errors.flatMap((e) => Object.values(e.constraints ?? {})).join('; ');
    throw new Error(`Invalid environment: ${details}`);
  }
  return env;
}
