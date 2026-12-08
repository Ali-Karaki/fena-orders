import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { ApiModule } from '../../src/api.module.js';
import { resetAndSeed } from '../../src/db/seed.js';
import { configureApp } from '../../src/http/configure-app.js';

export interface TestApp {
  app: INestApplication;
  db: DataSource;
  /** Back to freshly seeded data. */
  reset(): Promise<void>;
  close(): Promise<void>;
}

/** The real API module against the test database; HTTP calls go through supertest. */
export async function startApi(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [ApiModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication({ logger: ['error', 'warn'] }));
  await app.init();
  const db = app.get<DataSource>(getDataSourceToken());
  return { app, db, reset: () => resetAndSeed(db, { restartNumbers: true }), close: () => app.close() };
}
