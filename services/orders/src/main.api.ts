import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';
import type { Env } from './config/env.js';

const app = await NestFactory.create(ApiModule);
app.enableShutdownHooks();
const port = app.get(ConfigService<Env, true>).get('API_PORT', { infer: true });
await app.listen(port);
new Logger('Api').log(`Orders API listening on http://localhost:${port}`);
