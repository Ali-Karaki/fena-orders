import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module.js';

const app = await NestFactory.createApplicationContext(WorkerModule);
// On SIGINT / SIGTERM: stop the periodic tasks, let a run in progress finish, then exit.
app.enableShutdownHooks();
new Logger('Worker').log('Orders worker started');
