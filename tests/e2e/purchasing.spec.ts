import { expect, test } from '@playwright/test';
import { adminCredentials, api, login } from './support';

interface Created {
  id: string;
}

/**
 * Purchase → receive → stock, through the UI: order 100 units at EUR 50,
 * receive 60 and then 40, and check order status, total, stock and ledger.
 */
test.describe('purchasing and receiving', () => {
  const run = Date.now().toString(36).toUpperCase();
  const sku = `PO-E2E-${run}`;

  test('order 100 × EUR 50, receive 60 then 40, stock on hand 100', async ({ page }) => {
    const { email, password } = adminCredentials();
    await login(page, email, password);

    // Arrange master data through the API.
    const units = await api<Array<{ id: string; code: string }>>(page, 'GET', '/units-of-measure');
    const ea = units.find((u) => u.code === 'EA')!.id;
    const product = await api<{ variants: Created[] }>(page, 'POST', '/products', {
      name: `Purchasing E2E ${run}`,
      variants: [{ sku, name: 'Standard', unitOfMeasureId: ea }],
    });
    const supplier = await api<Created>(page, 'POST', '/suppliers', {
      code: `SUP-P-${run}`,
      name: `Purchasing Supplier ${run}`,
      currency: 'EUR',
      paymentTermsDays: 30,
    });
    await api(page, 'POST', `/suppliers/${supplier.id}/products`, {
      productVariantId: product.variants[0].id,
      purchasePrice: '50.00',
      leadTimeDays: 7,
      minOrderQuantity: 1,
    });
    const warehouse = await api<Created>(page, 'POST', '/warehouses', {
      code: `WH-P-${run}`,
      name: `Purchasing Warehouse ${run}`,
    });
    await api(page, 'POST', `/warehouses/${warehouse.id}/locations`, {
      code: 'RCV-01',
      name: 'Receiving bay',
    });

    // Create the purchase order in the UI.
    await page.goto('/purchasing/orders');
    await page.getByRole('button', { name: 'New purchase order' }).click();
    await page.getByLabel('Supplier').selectOption({
      label: `SUP-P-${run} · Purchasing Supplier ${run} (EUR)`,
    });
    await page
      .getByLabel('Deliver to warehouse')
      .selectOption({ label: `WH-P-${run} · Purchasing Warehouse ${run}` });
    await page.getByRole('button', { name: 'Create draft' }).click();
    await expect(page).toHaveURL(/\/purchasing\/orders\/[0-9a-f-]{36}$/);
    const status = page.locator('app-page-header app-status-badge');
    await expect(status).toHaveText('Draft');

    await page.getByRole('combobox', { name: 'SKU' }).fill(sku);
    await page.getByRole('option', { name: new RegExp(sku) }).click();
    await page.getByLabel('Quantity', { exact: true }).fill('100');
    await page.getByRole('button', { name: 'Add line' }).click();
    const lines = page.getByRole('table', { name: 'Order lines' });
    await expect(lines.getByText(sku)).toBeVisible();
    await expect(page.locator('.totals')).toContainText('5,000.00');

    await page.getByRole('button', { name: 'Confirm order' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm order' }).click();
    await expect(status).toHaveText('Confirmed');

    // Receive 60.
    await page.getByRole('button', { name: 'Receive goods' }).click();
    await page.getByLabel(`Quantity to receive for ${sku}`).fill('60');
    await page.getByRole('button', { name: 'Post receipt' }).click();
    await expect(status).toHaveText('Partially received');
    await expect(lines.getByRole('row').nth(1)).toContainText('60');

    // Receive the remaining 40 (prefilled).
    await page.getByRole('button', { name: 'Receive goods' }).click();
    await expect(page.getByLabel(`Quantity to receive for ${sku}`)).toHaveValue('40');
    await page.getByRole('button', { name: 'Post receipt' }).click();
    await expect(status).toHaveText('Received');
    await expect(page.getByRole('button', { name: 'Receive goods' })).toHaveCount(0);
    await expect(page.getByRole('table', { name: 'Goods receipts' }).getByRole('row')).toHaveCount(
      3,
    );

    // Stock and ledger.
    await page.goto('/inventory');
    await page.getByRole('searchbox', { name: 'Search stock' }).fill(sku);
    const stock = page.getByRole('table', { name: 'Stock on hand' });
    await expect(stock.getByRole('row')).toHaveCount(2);
    await expect(stock.getByRole('row').nth(1)).toContainText('100');

    await page.goto('/inventory/movements');
    await page.getByRole('searchbox', { name: 'Search movements' }).fill(sku);
    const ledger = page.getByRole('table', { name: 'Stock movements' });
    await expect(ledger.getByRole('row')).toHaveCount(3);
    await expect(ledger.getByRole('row').nth(1)).toContainText('+40');
    await expect(ledger.getByRole('row').nth(2)).toContainText('+60');

    await page.goto('/inventory');
    await page.getByRole('button', { name: 'Reconcile ledger' }).click();
    await expect(page.getByRole('status').filter({ hasText: /balances match/ })).toBeVisible();
  });
});
