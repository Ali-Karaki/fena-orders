import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './env.js';

/** Reads .env from the service folder or the repo root; real environment variables win. */
export const AppConfigModule = ConfigModule.forRoot({
  isGlobal: true,
  cache: true,
  envFilePath: ['.env', '../../.env'],
  validate: validateEnv,
});
