import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';

const app = await NestFactory.createApplicationContext(WorkerModule);
app.enableShutdownHooks();

// Nothing holds the event loop open until the worker gets jobs (step 5), so keep it alive;
// the shutdown hooks close the app and end the process on SIGINT / SIGTERM.
setInterval(() => {}, 1 << 30);
new Logger('Worker').log('Orders worker started');
