import { expect, test } from '@playwright/test';
import { adminCredentials, api, login } from './support';

interface Created {
  id: string;
}

/**
 * Customers and draft sales orders through the UI: create a customer with a
 * shipping address, draft an order with one line, and check that stock on
 * hand is unchanged (drafts never reserve or reduce inventory). Finally the
 * dashboard renders its KPI tiles and chart table views.
 */
test.describe('customers and draft sales orders', () => {
  const run = Date.now().toString(36).toUpperCase();
  const sku = `SO-E2E-${run}`;
  const code = `CUS-${run}`;

  test('customer, address and draft order leave stock unchanged', async ({ page }) => {
    const { email, password } = adminCredentials();
    await login(page, email, password);

    // Arrange a SKU with 5 units on hand.
    const units = await api<Array<{ id: string; code: string }>>(page, 'GET', '/units-of-measure');
    const ea = units.find((u) => u.code === 'EA')!.id;
    const product = await api<{ variants: Created[] }>(page, 'POST', '/products', {
      name: `Sales E2E ${run}`,
      variants: [{ sku, name: 'Standard', unitOfMeasureId: ea }],
    });
    const variantId = product.variants[0].id;
    const warehouse = await api<Created>(page, 'POST', '/warehouses', {
      code: `WH-S-${run}`,
      name: `Sales Warehouse ${run}`,
    });
    const location = await api<{ locations: Created[] }>(
      page,
      'POST',
      `/warehouses/${warehouse.id}/locations`,
      { code: 'A-01', name: 'Aisle A' },
    );
    await api(page, 'POST', '/inventory/adjustments', {
      operationId: crypto.randomUUID(),
      productVariantId: variantId,
      storageLocationId: location.locations[0].id,
      kind: 'opening_stock',
      quantity: 5,
    });

    // Customer and shipping address in the UI.
    await page.goto('/customers');
    await page.getByRole('button', { name: 'New customer' }).click();
    await page.getByLabel('Code', { exact: true }).fill(code);
    await page.getByLabel('Name', { exact: true }).fill(`Example Retail ${run}`);
    await page.getByLabel('Email').fill(`orders-${run.toLowerCase()}@example.test`);
    await page.getByRole('button', { name: 'Create customer' }).click();
    await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Add address' }).click();
    await page.getByLabel('Street and number').fill('1 Example Street');
    await page.getByLabel('City').fill('Utrecht');
    await page.getByLabel('Country (ISO-2)').fill('nl');
    await page.getByRole('dialog').getByRole('button', { name: 'Add address' }).click();
    await expect(page.getByRole('table', { name: 'Addresses' })).toContainText('1 Example Street');
    await expect(page.getByRole('table', { name: 'Addresses' })).toContainText('Default');

    // Draft sales order from the customer page.
    await page.getByRole('link', { name: 'New sales order' }).click();
    await expect(page.getByLabel('Customer', { exact: true })).toHaveValue(/[0-9a-f-]{36}/);
    await page.getByLabel('Customer reference').fill(`REF-${run}`);
    await page.getByRole('button', { name: 'Create draft' }).click();
    await expect(page).toHaveURL(/\/sales\/orders\/[0-9a-f-]{36}$/);
    await expect(page.locator('app-page-header app-status-badge')).toHaveText('Draft');
    await expect(page.getByText('1 Example Street, Utrecht NL')).toBeVisible();

    await page.getByRole('combobox', { name: 'SKU' }).fill(sku);
    await page.getByRole('option', { name: new RegExp(sku) }).click();
    await page.getByLabel('Quantity').fill('8');
    await page.getByLabel(/Unit price/).fill('79.90');
    await page.getByRole('button', { name: 'Add line' }).click();
    const lines = page.getByRole('table', { name: 'Order lines' });
    await expect(lines).toContainText(sku);
    await expect(lines).toContainText('Partly in stock');
    await expect(page.locator('.totals')).toContainText('639.20');

    // Drafts do not touch inventory.
    const balances = await api<{ items: Array<{ onHand: number }> }>(
      page,
      'GET',
      `/inventory/balances?productVariantId=${variantId}`,
    );
    expect(balances.items.reduce((n, b) => n + b.onHand, 0)).toBe(5);

    // Cancel the draft.
    await page.getByRole('button', { name: 'Cancel order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel order' }).click();
    await expect(page.locator('app-page-header app-status-badge')).toHaveText('Cancelled');
    await expect(page.getByRole('button', { name: 'Add line' })).toHaveCount(0);
  });

  test('dashboard shows KPIs and chart data tables', async ({ page }) => {
    const { email, password } = adminCredentials();
    await login(page, email, password);
    await expect(page.locator('.kpi-label', { hasText: 'Units on hand' })).toBeVisible();
    await expect(page.locator('app-dashboard canvas').first()).toBeVisible();
    await page.getByText('Show data table').first().click();
    await expect(page.getByRole('table').first()).toBeVisible();
  });
});
