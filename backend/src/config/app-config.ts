import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  validateSync,
} from 'class-validator';

const toBool = ({ value }: { value: unknown }) =>
  value === undefined || value === '' ? undefined : String(value).toLowerCase() === 'true';
const toInt = ({ value }: { value: unknown }) =>
  value === undefined || value === '' ? undefined : Number(value);

/**
 * Validated environment configuration. Startup fails fast with a readable
 * message when a required key is missing or malformed.
 */
export class EnvironmentVariables {
  @IsIn(['development', 'test', 'production'])
  APP_ENV: 'development' | 'test' | 'production' = 'development';

  @IsIn(['offline', 'online'])
  APP_MODE: 'offline' | 'online' = 'offline';

  @IsString()
  APP_HOST = '127.0.0.1';

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(65535)
  APP_PORT = 8002;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(65535)
  FRONTEND_PORT = 4202;

  @Matches(/^postgres(ql)?:\/\/.+/, { message: 'DATABASE_URL must be a postgres:// connection string' })
  DATABASE_URL!: string;

  @IsOptional()
  @IsString()
  TEST_DATABASE_URL?: string;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(100)
  DATABASE_POOL_SIZE = 10;

  @Transform(toBool)
  @IsBoolean()
  DATABASE_LOGGING = false;

  @Transform(toBool)
  @IsBoolean()
  REDIS_ENABLED = false;

  @Transform(toBool)
  @IsBoolean()
  EXTERNAL_INTEGRATIONS_ENABLED = false;

  @Transform(toInt)
  @IsInt()
  @Min(60)
  SESSION_TTL_SECONDS = 28800;

  @Transform(toInt)
  @IsInt()
  @Min(60)
  SESSION_REMEMBER_TTL_SECONDS = 1209600;

  @Transform(toBool)
  @IsBoolean()
  COOKIE_SECURE = false;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  LOGIN_MAX_FAILED_ATTEMPTS = 5;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  LOGIN_LOCK_MINUTES = 15;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  LOGIN_RATE_LIMIT_PER_MINUTE = 10;

  @Transform(toBool)
  @IsBoolean()
  SWAGGER_ENABLED = true;
}

export type AppConfig = EnvironmentVariables;

export function validateEnvironment(raw: Record<string, unknown>): EnvironmentVariables {
  const config = plainToInstance(EnvironmentVariables, raw, { exposeDefaultValues: true });
  const errors = validateSync(config, { skipMissingProperties: false, whitelist: false });
  if (errors.length > 0) {
    const details = errors
      .map((e) => `  - ${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${details}`);
  }
  if (config.REDIS_ENABLED) {
    throw new Error(
      'Invalid configuration:\n  - REDIS_ENABLED: Redis is not supported in V0.1; set it to false',
    );
  }
  if (config.EXTERNAL_INTEGRATIONS_ENABLED) {
    throw new Error(
      'Invalid configuration:\n  - EXTERNAL_INTEGRATIONS_ENABLED: no external integrations exist in V0.1; set it to false',
    );
  }
  return config;
}

/** Injection token for the validated configuration object. */
export const APP_CONFIG = Symbol('APP_CONFIG');
