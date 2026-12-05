import { BadRequestException, type INestApplication, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { DomainErrorFilter } from './domain-error.filter.js';

function describe(errors: ValidationError[], prefix = ''): string[] {
  return errors.flatMap((e) => {
    const path = prefix ? `${prefix}.${e.property}` : e.property;
    return [...Object.values(e.constraints ?? {}).map((m) => `${path}: ${m}`), ...describe(e.children ?? [], path)];
  });
}

/** Everything the HTTP app needs beyond its module, shared by main.api.ts and the tests. */
export function configureApp(app: INestApplication): INestApplication {
  app.enableCors({ exposedHeaders: ['Idempotent-Replayed'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new BadRequestException({
          error: { code: 'invalid_request', message: 'The request is not valid.', details: { problems: describe(errors) } },
        }),
    }),
  );
  app.useGlobalFilters(new DomainErrorFilter());
  return app;
}
