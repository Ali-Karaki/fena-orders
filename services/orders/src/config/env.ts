import { plainToInstance } from 'class-transformer';
import { IsInt, Max, Min, validateSync } from 'class-validator';

/** Every setting the Orders service reads from the environment, checked once at startup. */
export class Env {
  @IsInt()
  @Min(1)
  @Max(65535)
  // The explicit type is needed: implicit conversion reads it from decorator metadata.
  API_PORT: number = 4100;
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
