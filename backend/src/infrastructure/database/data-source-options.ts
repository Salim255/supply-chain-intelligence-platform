import { DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities';
import { MIGRATIONS } from './migrations';
import { SnakeNamingStrategy } from './snake-naming.strategy';

export interface DatabaseOptions {
  url: string;
  poolSize?: number;
  logging?: boolean;
  /** Suppress TypeORM's own error logging (tests deliberately trigger constraint violations). */
  quiet?: boolean;
}

/**
 * Single source of truth for TypeORM options, used by the NestJS app, the
 * migration CLI, the bootstrap commands and the integration tests.
 * Schema synchronisation is always disabled: the schema is owned by migrations.
 */
export function buildDataSourceOptions(options: DatabaseOptions): DataSourceOptions {
  return {
    type: 'postgres',
    url: options.url,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTableName: 'schema_migrations',
    migrationsTransactionMode: 'each',
    synchronize: false,
    migrationsRun: false,
    namingStrategy: new SnakeNamingStrategy(),
    logging: options.logging ? ['query', 'error'] : options.quiet ? false : ['error', 'migration'],
    applicationName: 'scip-backend',
    // Every connection works in UTC regardless of the server's configuration.
    extra: { max: options.poolSize ?? 10, options: '-c TimeZone=UTC' },
  };
}

export function databaseUrlFromEnv(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (see .env.example)');
  return url;
}
