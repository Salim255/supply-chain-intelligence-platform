import { loadEnvFile } from '../../src/config/load-env';

/**
 * Point the application at the isolated test database before any module is
 * loaded. The development database is never touched by the test suite.
 */
loadEnvFile();
const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) throw new Error('TEST_DATABASE_URL must be set to run integration tests (see .env.example)');
if (testUrl === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL');

process.env.DATABASE_URL = testUrl;
process.env.APP_ENV = 'test';
process.env.DATABASE_LOGGING = 'false';
process.env.SWAGGER_ENABLED = 'false';
// Integration tests log in many times from 127.0.0.1; the rate limit itself is tested separately.
process.env.LOGIN_RATE_LIMIT_PER_MINUTE = '10000';
