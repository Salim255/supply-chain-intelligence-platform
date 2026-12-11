/**
 * DEVELOPMENT-ONLY bootstrap: creates the first organization and its administrator
 * from locally supplied values. Nothing is hardcoded and no credential is printed.
 *
 *   BOOTSTRAP_ADMIN_EMAIL=admin@example.test \
 *   BOOTSTRAP_ADMIN_NAME="Dev Admin" \
 *   BOOTSTRAP_ORG_CODE=DEMO BOOTSTRAP_ORG_NAME="Demo Distribution (synthetic)" \
 *   npm run bootstrap:admin
 *
 * The password is read from BOOTSTRAP_ADMIN_PASSWORD or, if unset, prompted for
 * on the terminal without echo. Refuses to run when APP_ENV=production.
 */
import 'reflect-metadata';
import { createInterface } from 'node:readline';
import { DataSource } from 'typeorm';
import { SystemRole } from '../../../common/auth/permissions';
import { loadEnvFile } from '../../../config/load-env';
import { Argon2PasswordHasher } from '../../../modules/identity/application/password-hasher';
import { provisionUser } from '../../../modules/identity/application/user-provisioning';
import { provisionOrganization } from '../../../modules/organizations/organization-provisioning';
import { buildDataSourceOptions, databaseUrlFromEnv } from '../data-source-options';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const output = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let prompted = false;
    output._writeToOutput = (s: string) => {
      if (!prompted) {
        output.output.write(s);
        prompted = true;
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  loadEnvFile();
  if ((process.env.APP_ENV ?? 'development') === 'production') {
    throw new Error(
      'bootstrap:admin is a development-only command and refuses to run when APP_ENV=production',
    );
  }
  const email = required('BOOTSTRAP_ADMIN_EMAIL');
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Administrator';
  const orgCode = required('BOOTSTRAP_ORG_CODE');
  const orgName = required('BOOTSTRAP_ORG_NAME');
  const currency = process.env.BOOTSTRAP_ORG_CURRENCY?.trim() || 'EUR';
  let password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
  if (!password) {
    if (!process.stdin.isTTY)
      throw new Error('Set BOOTSTRAP_ADMIN_PASSWORD or run in an interactive terminal');
    password = await promptHidden(`Password for ${email}: `);
  }

  const dataSource = new DataSource(buildDataSourceOptions({ url: databaseUrlFromEnv() }));
  await dataSource.initialize();
  try {
    const pending = await dataSource.showMigrations();
    if (pending) throw new Error('Pending migrations: run `npm run migration:run` first');
    const exists = await dataSource.query(`SELECT 1 FROM organizations WHERE code = $1`, [
      orgCode.toUpperCase(),
    ]);
    if (exists.length > 0)
      throw new Error(`Organization ${orgCode.toUpperCase()} already exists; nothing to do`);

    const result = await dataSource.transaction(async (manager) => {
      const org = await provisionOrganization(manager, {
        code: orgCode,
        name: orgName,
        baseCurrency: currency,
        isSynthetic: process.env.BOOTSTRAP_ORG_SYNTHETIC !== 'false',
      });
      const user = await provisionUser(manager, new Argon2PasswordHasher(), {
        organizationId: org.id,
        email,
        fullName,
        password,
        roleCodes: [SystemRole.OrganizationAdministrator],
      });
      await manager.query(
        `INSERT INTO audit_events (organization_id, actor_user_id, action, entity_type, entity_id, summary)
         VALUES ($1::uuid, $2, 'system.bootstrap', 'organization', $1::text, 'Development bootstrap created organization and administrator')`,
        [org.id, user.userId],
      );
      return { org, user };
    });
    console.log(
      `Created organization ${result.org.code} (${result.org.name}) and administrator ${email.toLowerCase()}.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(`bootstrap:admin failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
