import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { APP_CONFIG, AppConfig, validateEnvironment } from '../../src/config/app-config';
import { Argon2PasswordHasher } from '../../src/modules/identity/application/password-hasher';
import { provisionUser } from '../../src/modules/identity/application/user-provisioning';
import { provisionOrganization } from '../../src/modules/organizations/organization-provisioning';

export interface TestApp {
  app: INestApplication;
  dataSource: DataSource;
  close(): Promise<void>;
}

/** Boot the real application (all modules, guards, pipes, filters) against the test database. */
export async function createTestApp(envOverrides: Record<string, string> = {}): Promise<TestApp> {
  const config = validateEnvironment({ ...process.env, ...envOverrides });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config satisfies AppConfig)
    .compile();
  const app = moduleRef.createNestApplication({ logger: ['error'] });
  configureApp(app, config);
  await app.init();
  const dataSource = app.get<DataSource>(getDataSourceToken());
  return { app, dataSource, close: () => app.close() };
}

export const TEST_PASSWORD = 'Correct-Horse-42';

export function uniqueSuffix(): string {
  return randomBytes(4).toString('hex').toUpperCase();
}

const hasher = new Argon2PasswordHasher();

export interface SeededOrg {
  organizationId: string;
  code: string;
  adminEmail: string;
}

/** Create an isolated organization with an administrator directly through the provisioning functions. */
export async function seedOrganization(ds: DataSource, label = 'T'): Promise<SeededOrg> {
  const suffix = uniqueSuffix();
  const code = `${label}${suffix}`.slice(0, 32);
  const adminEmail = `admin-${suffix.toLowerCase()}@${label.toLowerCase()}.test`;
  const organizationId = await ds.transaction(async (manager) => {
    const org = await provisionOrganization(manager, { code, name: `Test org ${code}`, baseCurrency: 'EUR' });
    await provisionUser(manager, hasher, {
      organizationId: org.id,
      email: adminEmail,
      fullName: 'Test Admin',
      password: TEST_PASSWORD,
      roleCodes: ['organization_administrator'],
    });
    return org.id;
  });
  return { organizationId, code, adminEmail };
}

/** Add a user with the given roles to an organization. */
export async function seedUser(ds: DataSource, organizationId: string, roles: string[]): Promise<string> {
  const email = `user-${uniqueSuffix().toLowerCase()}@member.test`;
  await ds.transaction((manager) =>
    provisionUser(manager, hasher, {
      organizationId,
      email,
      fullName: 'Test User',
      password: TEST_PASSWORD,
      roleCodes: roles,
    }),
  );
  return email;
}

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/**
 * Minimal browser-like HTTP client: keeps cookies between requests and echoes
 * the XSRF-TOKEN cookie into the X-XSRF-TOKEN header like Angular's HttpClient.
 */
export class ApiClient {
  readonly cookies = new Map<string, string>();

  constructor(private readonly app: INestApplication) {}

  private store(res: request.Response): void {
    const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
    for (const c of raw ?? []) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      const value = decodeURIComponent(pair.slice(eq + 1));
      if (value === '' || /Expires=Thu, 01 Jan 1970/i.test(c)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(method: Method, path: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    let req = request(this.app.getHttpServer())[method](`/api/v1${path}`);
    if (this.cookies.size > 0) {
      req = req.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '));
    }
    const csrf = this.cookies.get('XSRF-TOKEN');
    if (opts.csrf !== false && csrf && method !== 'get') req = req.set('X-XSRF-TOKEN', csrf);
    if (body !== undefined) req = req.send(body as object);
    const res = await req;
    this.store(res);
    return res;
  }

  get(path: string) {
    return this.request('get', path);
  }
  post(path: string, body?: unknown, opts?: { csrf?: boolean }) {
    return this.request('post', path, body ?? {}, opts);
  }
  patch(path: string, body?: unknown) {
    return this.request('patch', path, body ?? {});
  }
  put(path: string, body?: unknown) {
    return this.request('put', path, body ?? {});
  }
  delete(path: string) {
    return this.request('delete', path);
  }

  async login(email: string, password = TEST_PASSWORD, remember = false) {
    await this.get('/auth/csrf');
    return this.post('/auth/login', { email, password, remember });
  }
}

export async function loggedInClient(app: INestApplication, email: string): Promise<ApiClient> {
  const client = new ApiClient(app);
  const res = await client.login(email);
  if (res.status !== 200)
    throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return client;
}
