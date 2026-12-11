import { ALL_PERMISSIONS } from '../src/common/auth/permissions';
import {
  ApiClient,
  createTestApp,
  loggedInClient,
  seedOrganization,
  seedUser,
  SeededOrg,
  TEST_PASSWORD,
  TestApp,
} from './support/test-app';

describe('Authentication and authorization (integration)', () => {
  let t: TestApp;
  let org: SeededOrg;

  beforeAll(async () => {
    t = await createTestApp();
    org = await seedOrganization(t.dataSource, 'AUTH');
  });

  afterAll(async () => {
    await t.close();
  });

  describe('login', () => {
    it('logs in with valid credentials and sets an HttpOnly session cookie plus a CSRF cookie', async () => {
      const client = new ApiClient(t.app);
      await client.get('/auth/csrf');
      const res = await client.post('/auth/login', {
        email: org.adminEmail.toUpperCase(),
        password: TEST_PASSWORD,
      });
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe(org.adminEmail);
      expect(res.body.activeOrganization.id).toBe(org.organizationId);
      expect(res.body.permissions).toEqual(expect.arrayContaining(['users.manage', 'inventory.adjust']));
      expect(JSON.stringify(res.body)).not.toMatch(/password|hash|token/i);

      const cookies = res.headers['set-cookie'] as unknown as string[];
      const session = cookies.find((c) => c.startsWith('scip_session='))!;
      expect(session).toMatch(/HttpOnly/i);
      expect(session).toMatch(/SameSite=Lax/i);
      expect(session).not.toMatch(/Max-Age/i); // browser-session cookie unless "remember" is chosen
      const csrf = cookies.find((c) => c.startsWith('XSRF-TOKEN='))!;
      expect(csrf).not.toMatch(/HttpOnly/i);

      const me = await client.get('/auth/me');
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe(org.adminEmail);
    });

    it('stores only a SHA-256 hash of the session token', async () => {
      const client = await loggedInClient(t.app, org.adminEmail);
      const token = client.cookies.get('scip_session')!;
      const rows = await t.dataSource.query(`SELECT token_hash FROM sessions WHERE token_hash = $1`, [token]);
      expect(rows).toHaveLength(0);
      const hashed = await t.dataSource.query(
        `SELECT 1 FROM sessions WHERE token_hash = encode(sha256($1::bytea), 'hex')`,
        [token],
      );
      expect(hashed).toHaveLength(1);
    });

    it('uses a persistent cookie with the remember-session TTL when "remember" is set', async () => {
      const client = new ApiClient(t.app);
      await client.get('/auth/csrf');
      const res = await client.post('/auth/login', {
        email: org.adminEmail,
        password: TEST_PASSWORD,
        remember: true,
      });
      expect(res.status).toBe(200);
      const session = (res.headers['set-cookie'] as unknown as string[]).find((c) =>
        c.startsWith('scip_session='),
      )!;
      expect(session).toMatch(/Max-Age=\d+/);
      expect(res.body.session.remember).toBe(true);
      const ttlMs = new Date(res.body.session.expiresAt).getTime() - Date.now();
      expect(ttlMs).toBeGreaterThan(13 * 24 * 3600 * 1000);
    });

    it('rejects a wrong password and an unknown email with the same generic message', async () => {
      const wrong = await new ApiClient(t.app).login(org.adminEmail, 'Wrong-password-99');
      const unknown = await new ApiClient(t.app).login('nobody@nowhere.test', 'Wrong-password-99');
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body.message).toBe('Invalid email or password');
      expect(unknown.body.message).toBe(wrong.body.message);
      expect(wrong.headers['set-cookie']?.toString() ?? '').not.toMatch(/scip_session=[^;]+;/);
    });

    it('rejects a login request without a CSRF token', async () => {
      const client = new ApiClient(t.app);
      await client.get('/auth/csrf');
      const res = await client.post(
        '/auth/login',
        { email: org.adminEmail, password: TEST_PASSWORD },
        { csrf: false },
      );
      expect(res.status).toBe(403);
    });

    it('validates the login payload', async () => {
      const client = new ApiClient(t.app);
      await client.get('/auth/csrf');
      const res = await client.post('/auth/login', { email: 'not-an-email', password: '' });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_FAILED');
    });

    it('locks the account after repeated failures (correct password rejected while locked)', async () => {
      const email = await seedUser(t.dataSource, org.organizationId, ['read_only_analyst']);
      for (let i = 0; i < 5; i++) {
        expect((await new ApiClient(t.app).login(email, 'Wrong-password-99')).status).toBe(401);
      }
      const locked = await new ApiClient(t.app).login(email, TEST_PASSWORD);
      expect(locked.status).toBe(401);
      expect(locked.body.message).toBe('Invalid email or password');
      const [user] = await t.dataSource.query(`SELECT locked_until FROM users WHERE email = $1`, [email]);
      expect(new Date(user.locked_until).getTime()).toBeGreaterThan(Date.now());
      const audit = await t.dataSource.query(
        `SELECT 1 FROM audit_events a JOIN users u ON u.id = a.actor_user_id
          WHERE u.email = $1 AND a.action = 'auth.account_locked'`,
        [email],
      );
      expect(audit).toHaveLength(1);
    });
  });

  describe('session lifecycle', () => {
    it('logout revokes the session server-side', async () => {
      const client = await loggedInClient(t.app, org.adminEmail);
      const stolenCookie = client.cookies.get('scip_session')!;
      const out = await client.post('/auth/logout');
      expect(out.status).toBe(204);
      expect((await client.get('/auth/me')).status).toBe(401);
      // Replaying the old cookie after logout must not work either.
      const replay = new ApiClient(t.app);
      replay.cookies.set('scip_session', stolenCookie);
      expect((await replay.get('/auth/me')).status).toBe(401);
    });

    it('rejects an expired session', async () => {
      const client = await loggedInClient(t.app, org.adminEmail);
      expect((await client.get('/auth/me')).status).toBe(200);
      await t.dataSource.query(
        `UPDATE sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
          WHERE token_hash = encode(sha256($1::bytea), 'hex')`,
        [client.cookies.get('scip_session')],
      );
      const res = await client.get('/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('UNAUTHENTICATED');
    });

    it('rejects state-changing requests whose CSRF token does not match the session', async () => {
      const client = await loggedInClient(t.app, org.adminEmail);
      client.cookies.set('XSRF-TOKEN', 'forged-token-value');
      const res = await client.patch('/profile', { jobTitle: 'Hacker' });
      expect(res.status).toBe(403);
    });

    it('changes the password, revokes other sessions and keeps the current one', async () => {
      const email = await seedUser(t.dataSource, org.organizationId, ['read_only_analyst']);
      const deviceA = await loggedInClient(t.app, email);
      const deviceB = await loggedInClient(t.app, email);
      const weak = await deviceA.post('/auth/change-password', {
        currentPassword: TEST_PASSWORD,
        newPassword: 'short',
      });
      expect(weak.status).toBe(400);
      const res = await deviceA.post('/auth/change-password', {
        currentPassword: TEST_PASSWORD,
        newPassword: 'Another-Secret-77',
      });
      expect(res.status).toBe(204);
      expect((await deviceA.get('/auth/me')).status).toBe(200);
      expect((await deviceB.get('/auth/me')).status).toBe(401);
      expect((await new ApiClient(t.app).login(email, TEST_PASSWORD)).status).toBe(401);
      expect((await new ApiClient(t.app).login(email, 'Another-Secret-77')).status).toBe(200);
    });
  });

  describe('account administration', () => {
    it('disabling an account revokes its sessions and blocks login', async () => {
      const admin = await loggedInClient(t.app, org.adminEmail);
      const email = await seedUser(t.dataSource, org.organizationId, ['warehouse_operator']);
      const user = await loggedInClient(t.app, email);
      const userId = (await user.get('/auth/me')).body.user.id as string;

      const disabled = await admin.patch(`/users/${userId}/status`, { status: 'disabled' });
      expect(disabled.status).toBe(200);
      expect(disabled.body.accountStatus).toBe('disabled');
      expect((await user.get('/auth/me')).status).toBe(401);
      const login = await new ApiClient(t.app).login(email);
      expect(login.status).toBe(401);
      expect(login.body.message).toBe('Invalid email or password');

      const reactivated = await admin.patch(`/users/${userId}/status`, { status: 'active' });
      expect(reactivated.body.accountStatus).toBe('active');
      expect((await new ApiClient(t.app).login(email)).status).toBe(200);
    });

    it('administrators create accounts with roles; the new user can log in with those permissions', async () => {
      const admin = await loggedInClient(t.app, org.adminEmail);
      const created = await admin.post('/users', {
        email: 'New.Analyst@Example.test',
        fullName: 'New Analyst',
        password: 'Initial-Password-1',
        roleCodes: ['read_only_analyst'],
      });
      expect(created.status).toBe(201);
      expect(created.body.email).toBe('new.analyst@example.test');
      expect(created.body.roles).toEqual(['read_only_analyst']);
      expect(JSON.stringify(created.body)).not.toMatch(/hash|password/i);

      const analyst = new ApiClient(t.app);
      const login = await analyst.login('new.analyst@example.test', 'Initial-Password-1');
      expect(login.status).toBe(200);
      expect(login.body.permissions).not.toContain('inventory.adjust');

      const duplicate = await admin.post('/users', {
        email: 'new.analyst@example.test',
        fullName: 'Dup',
        roleCodes: ['read_only_analyst'],
      });
      expect(duplicate.status).toBe(409);
    });

    it('refuses to remove the last administrator', async () => {
      const solo = await seedOrganization(t.dataSource, 'SOLO');
      const admin = await loggedInClient(t.app, solo.adminEmail);
      const me = (await admin.get('/auth/me')).body.user.id as string;
      const res = await admin.put(`/users/${me}/roles`, { roleCodes: ['read_only_analyst'] });
      expect(res.status).toBe(422);
    });
  });

  describe('authorization', () => {
    it('rejects unauthenticated access to protected resources', async () => {
      const anon = new ApiClient(t.app);
      expect((await anon.get('/users')).status).toBe(401);
      expect((await anon.get('/auth/me')).status).toBe(401);
      expect((await anon.get('/health')).status).toBe(200);
    });

    it('rejects users that lack the required permission', async () => {
      const email = await seedUser(t.dataSource, org.organizationId, ['read_only_analyst']);
      const analyst = await loggedInClient(t.app, email);
      expect((await analyst.get('/users')).status).toBe(403);
      const res = await analyst.post('/users', {
        email: 'x@y.test',
        fullName: 'X',
        password: 'Abcdefghijk1',
        roleCodes: ['read_only_analyst'],
      });
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('FORBIDDEN');
      expect((await analyst.get('/audit-events')).status).toBe(403);
    });

    it('prevents cross-organization access and switching into foreign organizations', async () => {
      const other = await seedOrganization(t.dataSource, 'OTHER');
      const otherUserEmail = await seedUser(t.dataSource, other.organizationId, ['read_only_analyst']);
      const otherAdmin = await loggedInClient(t.app, other.adminEmail);
      const otherUserId = (await otherAdmin.get('/users')).body.items.find(
        (u: { email: string }) => u.email === otherUserEmail,
      ).id as string;

      const admin = await loggedInClient(t.app, org.adminEmail);
      expect((await admin.get(`/users/${otherUserId}`)).status).toBe(404);
      expect((await admin.patch(`/users/${otherUserId}/status`, { status: 'disabled' })).status).toBe(404);
      const switched = await admin.post('/auth/switch-organization', {
        organizationId: other.organizationId,
      });
      expect(switched.status).toBe(403);
      const list = await admin.get('/users?pageSize=100');
      expect(list.body.items.map((u: { email: string }) => u.email)).not.toContain(otherUserEmail);
    });

    it('lets a member of several organizations switch between them', async () => {
      const second = await seedOrganization(t.dataSource, 'MULTI');
      const secondAdmin = await loggedInClient(t.app, second.adminEmail);
      const added = await secondAdmin.post('/users', {
        email: org.adminEmail,
        fullName: 'Shared',
        roleCodes: ['read_only_analyst'],
      });
      expect(added.status).toBe(201);

      const user = await loggedInClient(t.app, org.adminEmail);
      const res = await user.post('/auth/switch-organization', { organizationId: second.organizationId });
      expect(res.status).toBe(200);
      expect(res.body.activeOrganization.id).toBe(second.organizationId);
      expect(res.body.permissions).not.toContain('users.manage');
      expect((await user.get('/users')).status).toBe(403);
    });
  });

  describe('database invariants', () => {
    it('the permission catalogue in the database matches the application', async () => {
      const rows: Array<{ code: string }> = await t.dataSource.query(
        `SELECT code FROM permissions ORDER BY code`,
      );
      expect(rows.map((r) => r.code)).toEqual([...ALL_PERMISSIONS].sort());
    });

    it('audit events are immutable', async () => {
      await expect(t.dataSource.query(`UPDATE audit_events SET action = 'tampered'`)).rejects.toThrow(
        /immutable/,
      );
      await expect(t.dataSource.query(`DELETE FROM audit_events`)).rejects.toThrow(/immutable/);
    });
  });
});

describe('Login rate limiting (integration)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ LOGIN_RATE_LIMIT_PER_MINUTE: '3' });
  });
  afterAll(() => t.close());

  it('returns 429 after the per-IP login limit is exceeded', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await new ApiClient(t.app).login('limit@nowhere.test', 'Wrong-password-99')).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[3]).toBe(429);
  });
});
