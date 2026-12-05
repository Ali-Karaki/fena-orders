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
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { enableImplicitConversion: true, excludeExtraneousValues: false });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    const details = errors.flatMap((e) => Object.values(e.constraints ?? {})).join('; ');
    throw new Error(`Invalid environment: ${details}`);
  }
  return env;
}
