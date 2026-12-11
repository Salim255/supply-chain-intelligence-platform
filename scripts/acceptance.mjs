#!/usr/bin/env node
/**
 * End-to-end acceptance run (specification §21) on an isolated database.
 *
 *   npm run test:acceptance                # build, then run everything
 *   npm run test:acceptance -- --skip-build
 *   npm run test:acceptance -- --scenario-only   # skip the browser regression suite
 *   npm run test:acceptance -- --headed
 *
 * Steps:
 *   1. start the project-local PostgreSQL cluster (scripts/db.sh start)
 *   2. recreate the isolated database scip_e2e and apply all migrations
 *   3. bootstrap an administrator with a random password (kept in memory, never printed)
 *   4. start the compiled NestJS API and serve the production Angular build
 *      (small static server with an /api proxy, same origin as in development)
 *   5–20. Playwright, phase "before-restart"
 *   21. stop and start the API process
 *   22–23. Playwright, phase "after-restart"
 *   then the browser regression suite (tests/e2e) against the same stack.
 *
 * Nothing here touches the development database (scip) or any other cluster.
 * No dependencies beyond the repository's own devDependencies.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, openSync, rmSync, statSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const BACKEND = join(ROOT, 'backend');
const FRONTEND_DIST = join(ROOT, 'frontend', 'dist', 'scip-frontend', 'browser');
const WORK = join(ROOT, '.local', 'acceptance');
const DB_NAME = process.env.SCIP_E2E_DB_NAME ?? 'scip_e2e';
const API_PORT = Number(process.env.ACCEPTANCE_API_PORT ?? 8102);
const WEB_PORT = Number(process.env.ACCEPTANCE_WEB_PORT ?? 4302);
const HOST = '127.0.0.1';
const args = new Set(process.argv.slice(2));

const results = [];
let api = null;
let web = null;

function log(message) {
  process.stdout.write(`\n\x1b[1m[acceptance]\x1b[0m ${message}\n`);
}

function run(cmd, cmdArgs, options = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit', ...options });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} exited with ${r.status}`);
}

function capture(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs[0]} failed: ${r.stderr}`);
  return r.stdout.trim();
}

function assertPortFree(port) {
  return new Promise((ok, fail) => {
    const probe = createNetServer()
      .once('error', () => fail(new Error(`Port ${port} is in use; set ACCEPTANCE_*_PORT`)))
      .once('listening', () => probe.close(ok))
      .listen(port, HOST);
  });
}

async function waitFor(url, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/** A strong random password that satisfies the password policy (letters and digits). */
function randomPassword() {
  return `Acc-${randomBytes(18).toString('base64url')}-9a`;
}

function apiEnv(databaseUrl) {
  return {
    ...process.env,
    APP_ENV: 'development',
    APP_MODE: 'offline',
    APP_HOST: HOST,
    APP_PORT: String(API_PORT),
    FRONTEND_PORT: String(WEB_PORT),
    DATABASE_URL: databaseUrl,
    SWAGGER_ENABLED: 'false',
    // The regression suite signs in more often than the production default allows per minute.
    LOGIN_RATE_LIMIT_PER_MINUTE: '200',
  };
}

async function startApi(databaseUrl) {
  const out = openSync(join(WORK, 'api.log'), 'a');
  api = spawn(process.execPath, ['dist/main.js'], {
    cwd: BACKEND,
    env: apiEnv(databaseUrl),
    stdio: ['ignore', out, out],
  });
  api.once('exit', (code) => {
    if (code !== null && code !== 0) log(`API exited with code ${code} (see ${WORK}/api.log)`);
  });
  await waitFor(`http://${HOST}:${API_PORT}/api/v1/health`);
  log(`API running (pid ${api.pid}) on http://${HOST}:${API_PORT}/api/v1`);
}

function stopApi() {
  if (!api || api.exitCode !== null) return Promise.resolve();
  const child = api;
  return new Promise((done) => {
    child.once('exit', done);
    child.kill('SIGTERM');
    setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 10_000);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Serves the production Angular build (SPA fallback) and proxies /api to the API. */
function startWeb() {
  const index = join(FRONTEND_DIST, 'index.html');
  if (!existsSync(index)) throw new Error(`No production build at ${FRONTEND_DIST}`);
  web = createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      const upstream = httpRequest(
        { host: HOST, port: API_PORT, path: req.url, method: req.method, headers: req.headers },
        (up) => {
          res.writeHead(up.statusCode ?? 502, up.headers);
          up.pipe(res);
        },
      );
      upstream.on('error', () => {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'API unavailable' }));
      });
      req.pipe(upstream);
      return;
    }
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = normalize(join(FRONTEND_DIST, path));
    const inside = file.startsWith(FRONTEND_DIST + sep);
    const target = inside && existsSync(file) && statSync(file).isFile() ? file : index;
    res.writeHead(200, {
      'content-type': MIME[extname(target)] ?? 'application/octet-stream',
      'cache-control': target === index ? 'no-store' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    createReadStream(target).pipe(res);
  });
  return new Promise((ok) => web.listen(WEB_PORT, HOST, ok));
}

/**
 * Runs Playwright asynchronously: the static server lives in this process, so a
 * blocking spawnSync would stop it from answering the browser.
 */
function playwright(label, extraArgs, env) {
  log(`Playwright: ${label}`);
  return new Promise((done) => {
    const child = spawn('npx', ['playwright', 'test', ...extraArgs], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, E2E_BASE_URL: `http://${HOST}:${WEB_PORT}`, ...env },
    });
    child.once('exit', (code) => {
      results.push({ label, ok: code === 0 });
      done(code === 0);
    });
  });
}

async function main() {
  mkdirSync(WORK, { recursive: true, mode: 0o700 });
  rmSync(join(WORK, 'api.log'), { force: true });
  await assertPortFree(API_PORT);
  await assertPortFree(WEB_PORT);

  // 1. PostgreSQL (project-local cluster only).
  log('1. Starting PostgreSQL (project-local cluster)');
  run('sh', ['scripts/db.sh', 'start']);

  // 2. Fresh isolated database + migrations.
  log(`2. Recreating isolated database ${DB_NAME} and applying migrations`);
  run('sh', ['scripts/db.sh', 'reset-db', DB_NAME]);
  const databaseUrl = capture('sh', ['scripts/db.sh', 'url', DB_NAME]);
  const dbEnv = { ...process.env, DATABASE_URL: databaseUrl };
  run('npm', ['--prefix', 'backend', 'run', 'migration:run'], { env: dbEnv });

  if (!args.has('--skip-build')) {
    log('Building the API and the production Angular bundle');
    run('npm', ['--prefix', 'backend', 'run', 'build']);
    run('npm', ['--prefix', 'frontend', 'run', 'build']);
  }

  // 3. Development administrator with a random password (never printed or written).
  log('3. Bootstrapping the development administrator');
  const admin = { email: 'acceptance.admin@example.test', password: randomPassword() };
  run('npm', ['--prefix', 'backend', 'run', 'bootstrap:admin'], {
    env: {
      ...dbEnv,
      BOOTSTRAP_ADMIN_EMAIL: admin.email,
      BOOTSTRAP_ADMIN_NAME: 'Acceptance Administrator',
      BOOTSTRAP_ADMIN_PASSWORD: admin.password,
      BOOTSTRAP_ORG_CODE: 'ACCEPT',
      BOOTSTRAP_ORG_NAME: 'Acceptance Distribution (synthetic)',
      BOOTSTRAP_ORG_CURRENCY: 'EUR',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  // 4. API + Angular production build.
  log('4. Starting NestJS and serving the Angular production build');
  await startApi(databaseUrl);
  await startWeb();
  log(`Web app on http://${HOST}:${WEB_PORT}`);

  const stateFile = join(WORK, 'scenario-state.json');
  rmSync(stateFile, { force: true });
  const e2eEnv = {
    E2E_ADMIN_EMAIL: admin.email,
    E2E_ADMIN_PASSWORD: admin.password,
    E2E_STATE_FILE: stateFile,
    ...(args.has('--headed') ? { E2E_HEADED: '1' } : {}),
  };
  const acceptance = ['-c', 'playwright.acceptance.config.ts'];

  // 5–20.
  const before = await playwright('§21 steps 5–20 (before restart)', acceptance, {
    ...e2eEnv,
    E2E_PHASE: 'before-restart',
  });

  if (before) {
    // 21. Restart the backend process.
    log('21. Restarting the backend');
    const oldPid = api.pid;
    await stopApi();
    await startApi(databaseUrl);
    results.push({ label: `§21 step 21 backend restarted (pid ${oldPid} → ${api.pid})`, ok: true });

    // 22–23.
    await playwright('§21 steps 22–23 (after restart)', acceptance, {
      ...e2eEnv,
      E2E_PHASE: 'after-restart',
    });
  }

  if (!args.has('--scenario-only')) {
    await playwright('browser regression suite (tests/e2e)', [], e2eEnv);
  }
  rmSync(stateFile, { force: true });
}

async function shutdown() {
  await stopApi();
  await new Promise((r) => (web ? web.close(r) : r()));
}

let failed = false;
try {
  await main();
} catch (error) {
  failed = true;
  log(`Aborted: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await shutdown();
}
log('Summary');
for (const r of results) process.stdout.write(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.label}\n`);
if (failed || results.some((r) => !r.ok) || results.length === 0) process.exit(1);
