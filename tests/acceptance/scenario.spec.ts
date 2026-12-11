import { expect, Page, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { adminCredentials, api, login } from '../e2e/support';

/**
 * Specification §21 — the end-to-end acceptance scenario, through the browser
 * against the real API and PostgreSQL (a fresh, isolated database).
 *
 * scripts/acceptance.mjs performs steps 1–4 (start PostgreSQL, migrate,
 * bootstrap the administrator, start NestJS and the Angular build), runs the
 * `before-restart` phase (steps 5–20), restarts the backend (step 21) and runs
 * the `after-restart` phase (steps 22–23). State passes between the phases
 * through E2E_STATE_FILE.
 */
const phase = process.env.E2E_PHASE;
const stateFile = process.env.E2E_STATE_FILE ?? '';

interface ScenarioState {
  run: string;
  category: string;
  product: string;
  sku: string;
  supplierCode: string;
  warehouseCode: string;
  poNumber: string;
  poId: string;
  viewerEmail: string;
  viewerPassword: string;
}

async function stockOnHand(page: Page, sku: string): Promise<string> {
  await page.goto('/inventory');
  await page.getByRole('searchbox', { name: 'Search stock' }).fill(sku);
  const rows = page.getByRole('table', { name: 'Stock on hand' }).getByRole('row');
  await expect(rows).toHaveCount(2);
  return (await rows.nth(1).innerText()).replace(/\s+/g, ' ');
}

function kpi(page: Page, label: string) {
  return page.locator('.kpi', { has: page.locator('.kpi-label', { hasText: label }) });
}

test.describe('§21 acceptance scenario', () => {
  test('steps 5–20: master data, purchase order 100 × EUR 50, two receipts, ledger and dashboard', async ({
    page,
  }) => {
    test.skip(phase !== 'before-restart', 'run by scripts/acceptance.mjs');
    const run = Date.now().toString(36).toUpperCase();
    const s: ScenarioState = {
      run,
      category: `Fasteners ${run}`,
      product: `Hex Bolt M8 ${run}`,
      sku: `BOLT-M8-${run}`,
      supplierCode: `SUP-${run}`,
      warehouseCode: `WH-${run}`,
      poNumber: '',
      poId: '',
      viewerEmail: `analyst-${run.toLowerCase()}@example.test`,
      viewerPassword: `Analyst-${run}-pass1`,
    };

    // 5. Log in through the browser.
    const admin = adminCredentials();
    await login(page, admin.email, admin.password);

    // 6. Create a product category.
    await page.goto('/products');
    await page.getByRole('button', { name: 'Categories' }).click();
    await page.getByLabel('New category name').fill(s.category);
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('dialog').getByText(s.category)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: /close/i }).click();

    // 7. Create a product and SKU (in the new category).
    await page.getByRole('button', { name: 'New product' }).click();
    await page.getByLabel('Product name').fill(s.product);
    await page.getByLabel('Category', { exact: true }).selectOption({ label: s.category });
    await page.getByLabel('SKU code').fill(s.sku);
    await page.getByLabel('SKU name').fill('Zinc plated, box of 100');
    await page.getByRole('button', { name: 'Create product' }).click();
    await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: s.product })).toBeVisible();

    // 8. Create a supplier.
    await page.goto('/suppliers');
    await page.getByRole('button', { name: 'New supplier' }).click();
    await page.getByLabel('Code', { exact: true }).fill(s.supplierCode);
    await page.getByLabel('Name', { exact: true }).fill(`Example Fasteners ${run}`);
    await page.getByLabel('Email').fill(`orders-${run.toLowerCase()}@supplier.example`);
    await page.getByRole('button', { name: 'Create supplier' }).click();
    await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);

    // 9. Associate the supplier with the SKU (EUR 50.00 per unit).
    await page.getByRole('button', { name: 'Add SKU' }).click();
    await page.getByRole('combobox', { name: 'SKU' }).fill(s.sku);
    await page.getByRole('option', { name: new RegExp(s.sku) }).click();
    await page.getByLabel(/Purchase price/).fill('50.00');
    await page.getByRole('button', { name: 'Add to catalog' }).click();
    await expect(page.getByRole('table', { name: 'Supplier catalog' })).toContainText(s.sku);

    // 10. Create a warehouse and storage location.
    await page.goto('/warehouses');
    await page.getByRole('button', { name: 'New warehouse' }).click();
    await page.getByLabel('Code', { exact: true }).fill(s.warehouseCode);
    await page.getByLabel('Name', { exact: true }).fill(`Main warehouse ${run}`);
    await page.getByRole('button', { name: 'Create warehouse' }).click();
    await expect(page).toHaveURL(/\/warehouses\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Add location' }).click();
    await page.getByLabel('Code', { exact: true }).fill('RCV-01');
    await page.getByLabel('Name', { exact: true }).fill('Receiving bay');
    await page.getByRole('button', { name: 'Add location' }).last().click();
    await expect(page.getByRole('table', { name: 'Storage locations' })).toContainText('RCV-01');

    // 11. Create a purchase order for 100 units at EUR 50 per unit.
    await page.goto('/purchasing/orders');
    await page.getByRole('button', { name: 'New purchase order' }).click();
    await page
      .getByLabel('Supplier')
      .selectOption({ label: `${s.supplierCode} · Example Fasteners ${run} (EUR)` });
    await page
      .getByLabel('Deliver to warehouse')
      .selectOption({ label: `${s.warehouseCode} · Main warehouse ${run}` });
    await page.getByRole('button', { name: 'Create draft' }).click();
    await expect(page).toHaveURL(/\/purchasing\/orders\/[0-9a-f-]{36}$/);
    s.poId = page.url().split('/').pop()!;
    const status = page.locator('app-page-header app-status-badge');
    await page.getByRole('combobox', { name: 'SKU' }).fill(s.sku);
    await page.getByRole('option', { name: new RegExp(s.sku) }).click();
    await page.getByLabel('Quantity', { exact: true }).fill('100');
    await page.getByLabel(/Unit price/).fill('50');
    await page.getByRole('button', { name: 'Add line' }).click();
    const lines = page.getByRole('table', { name: 'Order lines' });
    await expect(lines).toContainText(s.sku);
    await expect(page.locator('.totals')).toContainText('EUR 5,000.00');
    s.poNumber = (await page.getByRole('heading', { level: 1 }).innerText()).split(' ').pop()!;
    expect(s.poNumber).toMatch(/^PO-\d{6}$/);

    // 12. Confirm the purchase order.
    await page.getByRole('button', { name: 'Confirm order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm order' }).click();
    await expect(status).toHaveText('Confirmed');

    // 13. Receive 60 units.
    await page.getByRole('button', { name: 'Receive goods' }).click();
    await page.getByLabel(`Quantity to receive for ${s.sku}`).fill('60');
    await page.getByRole('button', { name: 'Post receipt' }).click();
    await expect(status).toHaveText('Partially received');

    // 15. The remaining order quantity is 40 (checked on the order before leaving it).
    const line = lines.getByRole('row').nth(1);
    await expect(line).toContainText('100 EA');
    await expect(line.locator('td').nth(3)).toHaveText('60'); // received
    await expect(line.locator('td').nth(4)).toHaveText('40'); // remaining

    // 14. Inventory equals 60 units.
    expect(await stockOnHand(page, s.sku)).toMatch(/\b60\b/);

    // 16. Receive the remaining 40 units (the dialog proposes exactly 40).
    await page.goto(`/purchasing/orders/${s.poId}`);
    await page.getByRole('button', { name: 'Receive goods' }).click();
    await expect(page.getByLabel(`Quantity to receive for ${s.sku}`)).toHaveValue('40');
    await page.getByRole('button', { name: 'Post receipt' }).click();

    // 18. The purchase order is fully received.
    await expect(status).toHaveText('Received');
    await expect(line.locator('td').nth(4)).toHaveText('0');
    await expect(page.getByRole('button', { name: 'Receive goods' })).toHaveCount(0);

    // 19. The total purchase value equals EUR 5,000.
    await expect(page.locator('.totals')).toContainText('EUR 5,000.00');
    const po = await api<{ totalAmount: string; unitsReceived: number; status: string }>(
      page,
      'GET',
      `/purchase-orders/${s.poId}`,
    );
    expect(po).toMatchObject({ totalAmount: '5000.0000', unitsReceived: 100, status: 'received' });

    // 17. Inventory equals 100 units.
    expect(await stockOnHand(page, s.sku)).toMatch(/\b100\b/);

    // 20. Movement history and dashboard.
    await page.goto('/inventory/movements');
    await page.getByRole('searchbox', { name: 'Search movements' }).fill(s.sku);
    const ledger = page.getByRole('table', { name: 'Stock movements' }).getByRole('row');
    await expect(ledger).toHaveCount(3);
    await expect(ledger.nth(1)).toContainText('+40');
    await expect(ledger.nth(1)).toContainText('100'); // balance after
    await expect(ledger.nth(2)).toContainText('+60');
    await expect(ledger.nth(2)).toContainText('60');

    await page.goto('/dashboard');
    await expect(kpi(page, 'Units on hand').locator('.kpi-value')).toHaveText('100');
    await expect(kpi(page, 'Stock value').locator('.kpi-value')).toHaveText('EUR 5,000.00');
    await expect(kpi(page, 'Open purchase orders').locator('.kpi-value')).toHaveText('0');
    const recent = page.locator('section.card', { hasText: 'Recent stock movements' });
    await expect(recent.getByRole('row')).toHaveCount(3);

    // Prepare step 23: an analyst account with read-only access, created in the admin UI.
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'New user' }).click();
    await page.getByLabel('Email').fill(s.viewerEmail);
    await page.getByLabel('Full name').fill(`Read-only Analyst ${run}`);
    await page.getByLabel('Initial password').fill(s.viewerPassword);
    await page.getByRole('checkbox', { name: 'Read-only analyst' }).check();
    await page.getByRole('button', { name: 'Create user' }).click();
    await expect(page.getByRole('table')).toContainText(s.viewerEmail);

    writeFileSync(stateFile, JSON.stringify(s, null, 2), { mode: 0o600 });
  });

  test('steps 22–23: data persists after the backend restart; an unauthorized user cannot modify inventory', async ({
    page,
  }) => {
    test.skip(phase !== 'after-restart', 'run by scripts/acceptance.mjs');
    const s = JSON.parse(readFileSync(stateFile, 'utf8')) as ScenarioState;

    // 22. All business data persists.
    const admin = adminCredentials();
    await login(page, admin.email, admin.password);

    await page.goto('/products');
    await page.getByRole('searchbox', { name: 'Search products' }).fill(s.sku);
    const products = page.getByRole('table', { name: 'Products' });
    await expect(products).toContainText(s.product);
    await expect(products).toContainText(s.category);

    await page.goto(`/purchasing/orders/${s.poId}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      `Purchase order ${s.poNumber}`,
    );
    await expect(page.locator('app-page-header app-status-badge')).toHaveText('Received');
    await expect(page.locator('.totals')).toContainText('EUR 5,000.00');
    await expect(page.getByRole('table', { name: 'Goods receipts' }).getByRole('row')).toHaveCount(
      3,
    );

    expect(await stockOnHand(page, s.sku)).toMatch(/\b100\b/);
    await page.getByRole('button', { name: 'Reconcile ledger' }).click();
    await expect(page.getByRole('status').filter({ hasText: /balances match/ })).toBeVisible();

    await page.goto('/inventory/movements');
    await page.getByRole('searchbox', { name: 'Search movements' }).fill(s.sku);
    await expect(page.getByRole('table', { name: 'Stock movements' }).getByRole('row')).toHaveCount(
      3,
    );

    await page.goto('/suppliers');
    await expect(page.getByRole('table', { name: 'Suppliers' })).toContainText(s.supplierCode);
    await page.goto('/warehouses');
    await expect(page.getByRole('table', { name: 'Warehouses' })).toContainText(s.warehouseCode);

    // 23. An unauthorized user cannot modify inventory.
    await page.getByTestId('user-menu').click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await login(page, s.viewerEmail, s.viewerPassword);

    // The UI offers no stock-changing action ...
    expect(await stockOnHand(page, s.sku)).toMatch(/\b100\b/);
    await expect(page.getByRole('button', { name: 'Adjust stock' })).toHaveCount(0);
    await page.goto(`/purchasing/orders/${s.poId}`);
    await expect(page.locator('app-page-header app-status-badge')).toHaveText('Received');
    await expect(page.getByRole('button', { name: /Receive goods|Cancel order/ })).toHaveCount(0);

    // ... and the API refuses a direct attempt with the analyst's valid session.
    const balances = await api<{
      items: Array<{ productVariantId: string; storageLocationId: string }>;
    }>(page, 'GET', `/inventory/balances?search=${encodeURIComponent(s.sku)}`);
    expect(balances.items).toHaveLength(1);
    const balance = balances.items[0];
    const cookies = await page.context().cookies();
    const xsrf = decodeURIComponent(cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? '');
    const attempt = await page.request.post('/api/v1/inventory/adjustments', {
      headers: { 'X-XSRF-TOKEN': xsrf },
      data: {
        operationId: crypto.randomUUID(),
        kind: 'issue',
        productVariantId: balance.productVariantId,
        storageLocationId: balance.storageLocationId,
        quantity: -10,
        reason: 'Unauthorized attempt',
      },
    });
    expect(attempt.status()).toBe(403);

    // Stock is unchanged.
    expect(await stockOnHand(page, s.sku)).toMatch(/\b100\b/);
  });
});
