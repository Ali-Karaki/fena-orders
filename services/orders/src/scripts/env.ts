import { existsSync } from 'node:fs';
import { validateEnv, type Env } from '../config/env.js';

/** For scripts outside Nest: load .env the same way the app does, then validate. */
export function loadEnv(): Env {
  for (const file of ['.env', '../../.env']) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
  return validateEnv(process.env);
}
