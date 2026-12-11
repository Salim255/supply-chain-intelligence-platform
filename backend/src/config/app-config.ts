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

  // ---- Authentication (see docs/authentication) ----

  /** A session ends after this much inactivity (standard sessions). */
  @Transform(toInt)
  @IsInt()
  @Min(60)
  SESSION_IDLE_TIMEOUT_SECONDS = 1800;

  /** Inactivity limit for "remember this device" sessions. */
  @Transform(toInt)
  @IsInt()
  @Min(60)
  SESSION_REMEMBER_IDLE_TIMEOUT_SECONDS = 604800;

  /** Sensitive operations (MFA changes, recovery codes) need a password/TOTP check this recent. */
  @Transform(toInt)
  @IsInt()
  @Min(60)
  @Max(3600)
  AUTH_REAUTH_WINDOW_SECONDS = 600;

  /**
   * Origins allowed to send state-changing requests (comma separated). Empty:
   * http://127.0.0.1:<FRONTEND_PORT> and http://localhost:<FRONTEND_PORT>.
   */
  @IsOptional()
  @IsString()
  AUTH_ALLOWED_ORIGINS?: string;

  /** Base URL used in links inside notifications (reset, verification, invitation). */
  @IsOptional()
  @Matches(/^https?:\/\/[^\s/]+$/, { message: 'AUTH_PUBLIC_BASE_URL must be an origin like https://app.example.com' })
  AUTH_PUBLIC_BASE_URL?: string;

  /**
   * Keys for encrypting secrets at rest (TOTP seeds): `keyId:base64key[,keyId:base64key...]`,
   * 32-byte keys, the first one encrypts. Required in production; without it MFA is unavailable.
   */
  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,16}:[A-Za-z0-9+/=_-]{43,44}(,[A-Za-z0-9_-]{1,16}:[A-Za-z0-9+/=_-]{43,44})*$/, {
    message: 'AUTH_ENCRYPTION_KEYS must look like key1:<base64 32-byte key>[,key0:<...>]',
  })
  AUTH_ENCRYPTION_KEYS?: string;

  /** invitation: accounts are created only from invitations; disabled: no registration at all. */
  @IsIn(['invitation', 'disabled'])
  AUTH_SIGNUP_MODE: 'invitation' | 'disabled' = 'invitation';

  /** Development only: expose the local notification outbox at /api/v1/dev/outbox (loopback only). */
  @Transform(toBool)
  @IsBoolean()
  AUTH_DEV_OUTBOX_ENABLED = false;

  @Transform(toInt)
  @IsInt()
  @Min(5)
  @Max(1440)
  PASSWORD_RESET_TTL_MINUTES = 30;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(168)
  EMAIL_VERIFICATION_TTL_HOURS = 24;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(720)
  INVITATION_TTL_HOURS = 72;

  @Transform(toInt)
  @IsInt()
  @Min(60)
  @Max(900)
  MFA_CHALLENGE_TTL_SECONDS = 300;

  /** Argon2id cost, tuned to the host (OWASP baseline: 19 MiB, t=2, p=1). */
  @Transform(toInt)
  @IsInt()
  @Min(19456)
  @Max(1048576)
  ARGON2_MEMORY_KIB = 19456;

  @Transform(toInt)
  @IsInt()
  @Min(2)
  @Max(10)
  ARGON2_TIME_COST = 2;

  @Transform(toInt)
  @IsInt()
  @Min(1)
  @Max(8)
  ARGON2_PARALLELISM = 1;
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
  if (config.APP_ENV === 'production') {
    const problems: string[] = [];
    if (!config.COOKIE_SECURE) problems.push('COOKIE_SECURE must be true in production (HTTPS only)');
    if (!config.AUTH_ENCRYPTION_KEYS) problems.push('AUTH_ENCRYPTION_KEYS is required in production');
    if (config.AUTH_DEV_OUTBOX_ENABLED) problems.push('AUTH_DEV_OUTBOX_ENABLED must be false in production');
    if (!config.AUTH_PUBLIC_BASE_URL?.startsWith('https://'))
      problems.push('AUTH_PUBLIC_BASE_URL must be an https:// origin in production');
    if (problems.length > 0) throw new Error(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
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

/** Origins allowed to send state-changing requests. */
export function allowedOrigins(config: AppConfig): string[] {
  const explicit = config.AUTH_ALLOWED_ORIGINS?.split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (explicit && explicit.length > 0) return explicit;
  return [`http://127.0.0.1:${config.FRONTEND_PORT}`, `http://localhost:${config.FRONTEND_PORT}`];
}

/** Origin used to build links in notifications. */
export function publicBaseUrl(config: AppConfig): string {
  return config.AUTH_PUBLIC_BASE_URL ?? allowedOrigins(config)[0];
}
