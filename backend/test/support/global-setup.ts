import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnvFile } from '../../src/config/load-env';
import { buildDataSourceOptions } from '../../src/infrastructure/database/data-source-options';

/** Recreate the test schema from scratch and apply every migration once per test run. */
export default async function globalSetup(): Promise<void> {
  loadEnvFile();
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  if (url === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL');
  const ds = new DataSource(buildDataSourceOptions({ url }));
  await ds.initialize();
  try {
    await ds.query('DROP SCHEMA IF EXISTS public CASCADE');
    await ds.query('CREATE SCHEMA public');
    await ds.runMigrations({ transaction: 'each' });
  } finally {
    await ds.destroy();
  }
}
