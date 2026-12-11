import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnvFile } from '../../config/load-env';
import { buildDataSourceOptions, databaseUrlFromEnv } from './data-source-options';

/** Data source used by the TypeORM CLI (`npm run migration:run`). */
loadEnvFile();
const dataSource = new DataSource(buildDataSourceOptions({ url: databaseUrlFromEnv() }));
export default dataSource;
