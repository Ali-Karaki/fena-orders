import { DataSource, type DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities.js';
import { InitialSchema1765281600000 } from './migrations/1765281600000-initial-schema.js';
import { RetentionIndexes1765454400000 } from './migrations/1765454400000-retention-indexes.js';

export const MIGRATIONS = [InitialSchema1765281600000, RetentionIndexes1765454400000];

/** Options shared by the Nest app and the stand-alone scripts. The schema comes only from migrations. */
export function dataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    extra: { max: 10 },
  };
}

export function createDataSource(url: string): DataSource {
  return new DataSource(dataSourceOptions(url));
}
