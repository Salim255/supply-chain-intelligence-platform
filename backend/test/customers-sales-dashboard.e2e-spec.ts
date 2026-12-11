import { randomUUID } from 'node:crypto';
import {
  ApiClient,
  createTestApp,
  loggedInClient,
  seedOrganization,
  seedUser,
  SeededOrg,
  TestApp,
  uniqueSuffix,
} from './support/test-app';

describe('Customers, draft sales orders and dashboard (integration)', () => {
  let t: TestApp;
  let org: SeededOrg;
  let admin: ApiClient;
  let variantId: string;
  let binId: string;
  let warehouseId: string;

  beforeAll(async () => {
    t = await createTestApp();
    org = await seedOrganization(t.dataSource, 'SAL');
    admin = await loggedInClient(t.app, org.adminEmail);
    const units = await admin.get('/units-of-measure');
    const ea = units.body.find((u: { code: string }) => u.code === 'EA').id;
    const product = await admin.post('/products', {
      name: 'Sellable widget',
      variants: [{ sku: `SELL-${uniqueSuffix()}`, name: 'Standard', unitOfMeasureId: ea }],
    });
    variantId = product.body.variants[0].id;
    const wh = await admin.post('/warehouses', { code: `WH-${uniqueSuffix()}`, name: 'Main' });
    warehouseId = wh.body.id;
    const loc = await admin.post(`/warehouses/${warehouseId}/locations`, { code: 'A-01', name: 'A' });
    binId = loc.body.locations[0].id;
    await admin.post('/inventory/adjustments', {
      operationId: randomUUID(),
      kind: 'opening_stock',
      productVariantId: variantId,
      storageLocationId: binId,
      quantity: 8,
    });
  });

  afterAll(() => t.close());

  async function createCustomer(client: ApiClient, extra: Record<string, unknown> = {}) {
    return client.post('/customers', {
      code: `c-${uniqueSuffix()}`,
      name: 'Northwind Retail (synthetic)',
      email: 'Orders@Northwind.Example',
      currency: 'eur',
      ...extra,
    });
  }

  describe('customers', () => {
    it('creates a customer with normalised code, email and currency', async () => {
      const res = await createCustomer(admin);
      expect(res.status).toBe(201);
      expect(res.body.code).toMatch(/^C-[0-9A-F]{8}$/);
      expect(res.body.email).toBe('orders@northwind.example');
      expect(res.body.currency).toBe('EUR');
      const dup = await admin.post('/customers', {
        code: res.body.code.toLowerCase(),
        name: 'Dup',
        currency: 'EUR',
      });
      expect(dup.status).toBe(409);
    });

    it('manages addresses with one default per type', async () => {
      const c = (await createCustomer(admin)).body;
      const first = await admin.post(`/customers/${c.id}/addresses`, {
        addressType: 'shipping',
        line1: 'Synthetic Street 1',
        city: 'Utrecht',
        countryCode: 'nl',
      });
      expect(first.status).toBe(201);
      expect(first.body.addresses[0]).toMatchObject({ isDefault: true, countryCode: 'NL' });
      const second = await admin.post(`/customers/${c.id}/addresses`, {
        addressType: 'shipping',
        line1: 'Synthetic Street 2',
        city: 'Utrecht',
        countryCode: 'NL',
        isDefault: true,
      });
      const defaults = second.body.addresses.filter((a: { isDefault: boolean }) => a.isDefault);
      expect(defaults).toHaveLength(1);
      expect(defaults[0].line1).toBe('Synthetic Street 2');
      const bad = await admin.post(`/customers/${c.id}/addresses`, {
        addressType: 'shipping',
        line1: 'X',
        city: 'Y',
        countryCode: 'Netherlands',
      });
      expect(bad.status).toBe(400);
    });

    it('lists and searches customers', async () => {
      const c = (await createCustomer(admin, { name: 'Zebra Findable Ltd' })).body;
      const res = await admin.get('/customers?search=zebra findable');
      expect(res.body.items.map((x: { id: string }) => x.id)).toContain(c.id);
    });
  });

  describe('draft sales orders', () => {
    it('creates a draft with exact totals, default shipping address and informational availability — without touching stock', async () => {
      const c = (await createCustomer(admin)).body;
      await admin.post(`/customers/${c.id}/addresses`, {
        addressType: 'shipping',
        line1: 'Dock 4',
        city: 'Rotterdam',
        countryCode: 'NL',
      });
      const movementsBefore = (await admin.get('/inventory/movements')).body.total;

      const res = await admin.post('/sales-orders', {
        customerId: c.id,
        customerReference: 'CUST-PO-1',
        lines: [{ productVariantId: variantId, quantity: 10, unitPrice: '19.99' }],
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'draft', currency: 'EUR', totalAmount: '199.9000' });
      expect(res.body.number).toMatch(/^SO-\d{6}$/);
      expect(res.body.shippingAddress.city).toBe('Rotterdam');
      expect(res.body.lines[0]).toMatchObject({ availableNow: 8, availability: 'partial' });

      // Drafts never reserve or move stock.
      const balance = await admin.get(`/inventory/balances?productVariantId=${variantId}`);
      expect(balance.body.items[0]).toMatchObject({ onHand: 8, reserved: 0, available: 8 });
      expect((await admin.get('/inventory/movements')).body.total).toBe(movementsBefore);
    });

    it('edits lines on drafts only and cancels', async () => {
      const c = (await createCustomer(admin)).body;
      const so = (await admin.post('/sales-orders', { customerId: c.id })).body;
      const withLine = await admin.post(`/sales-orders/${so.id}/lines`, {
        productVariantId: variantId,
        quantity: 3,
        unitPrice: '0.1',
      });
      expect(withLine.body.totalAmount).toBe('0.3000');
      const dupLine = await admin.post(`/sales-orders/${so.id}/lines`, {
        productVariantId: variantId,
        quantity: 1,
        unitPrice: '1',
      });
      expect(dupLine.status).toBe(409);
      const lineId = withLine.body.lines[0].id;
      const updated = await admin.patch(`/sales-orders/${so.id}/lines/${lineId}`, { quantity: 4 });
      expect(updated.body.totalAmount).toBe('0.4000');

      const cancelled = await admin.post(`/sales-orders/${so.id}/cancel`);
      expect(cancelled.body.status).toBe('cancelled');
      const afterCancel = await admin.patch(`/sales-orders/${so.id}/lines/${lineId}`, { quantity: 5 });
      expect(afterCancel.status).toBe(422);
    });

    it('rejects orders for customers on hold and shipping addresses of other customers', async () => {
      const onHold = (await createCustomer(admin)).body;
      await admin.patch(`/customers/${onHold.id}/status`, { status: 'on_hold' });
      expect((await admin.post('/sales-orders', { customerId: onHold.id })).status).toBe(422);

      const a = (await createCustomer(admin)).body;
      const b = (await createCustomer(admin)).body;
      const bWithAddress = await admin.post(`/customers/${b.id}/addresses`, {
        addressType: 'shipping',
        line1: 'Elsewhere 1',
        city: 'Ghent',
        countryCode: 'BE',
      });
      const res = await admin.post('/sales-orders', {
        customerId: a.id,
        shippingAddressId: bWithAddress.body.addresses[0].id,
      });
      expect(res.status).toBe(422);
    });

    it('enforces permissions: analysts read, sales operators write, warehouse operators have no access', async () => {
      const c = (await createCustomer(admin)).body;
      const analyst = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['read_only_analyst']),
      );
      expect((await analyst.get('/sales-orders')).status).toBe(200);
      expect((await analyst.post('/sales-orders', { customerId: c.id })).status).toBe(403);
      const seller = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['sales_operator']),
      );
      expect((await seller.post('/sales-orders', { customerId: c.id })).status).toBe(201);
      const operator = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['warehouse_operator']),
      );
      expect((await operator.get('/customers')).status).toBe(403);
    });

    it('isolates tenants', async () => {
      const c = (await createCustomer(admin)).body;
      const so = (await admin.post('/sales-orders', { customerId: c.id })).body;
      const other = await seedOrganization(t.dataSource, 'SOX');
      const outsider = await loggedInClient(t.app, other.adminEmail);
      expect((await outsider.get(`/customers/${c.id}`)).status).toBe(404);
      expect((await outsider.get(`/sales-orders/${so.id}`)).status).toBe(404);
      expect((await outsider.post('/sales-orders', { customerId: c.id })).status).toBe(404);
    });
  });

  describe('dashboard', () => {
    it('reports live figures computed from the database', async () => {
      const res = await admin.get('/dashboard');
      expect(res.status).toBe(200);
      expect(res.body.inventory.unitsOnHand).toBe(8);
      expect(res.body.inventory.skusInStock).toBe(1);
      // Opening stock has no purchase price: it is reported as unvalued, not guessed.
      expect(res.body.inventory.stockValue).toEqual({
        method: 'last_purchase_price',
        amounts: [],
        unvaluedUnits: 8,
      });
      expect(res.body.inventory.movementsLast30Days).toHaveLength(30);
      expect(res.body.inventory.movementsLast30Days.at(-1).inbound).toBe(8);
      expect(
        res.body.inventory.stockByWarehouse.find((w: { id: string }) => w.id === warehouseId).units,
      ).toBe(8);
      expect(res.body.sales.draftOrders).toBeGreaterThanOrEqual(1);
      expect(res.body.catalog.activeSkus).toBe(1);
    });

    it('values received stock at the last purchase price', async () => {
      const supplier = await admin.post('/suppliers', {
        code: `S-${uniqueSuffix()}`,
        name: 'S',
        currency: 'EUR',
      });
      const po = await admin.post('/purchase-orders', {
        supplierId: supplier.body.id,
        warehouseId,
        lines: [{ productVariantId: variantId, quantity: 2, unitPrice: '12.50' }],
      });
      await admin.post(`/purchase-orders/${po.body.id}/confirm`);
      await admin.post(`/purchase-orders/${po.body.id}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: po.body.lines[0].id, quantity: 2, storageLocationId: binId }],
      });
      const res = await admin.get('/dashboard');
      // 10 units on hand × EUR 12.50 (last receipt price) = 125.00
      expect(res.body.inventory.stockValue.amounts).toEqual([{ currency: 'EUR', amount: '125.0000' }]);
      expect(
        res.body.purchasing.ordersByStatus.find((s: { status: string }) => s.status === 'received').count,
      ).toBe(1);
    });

    it('omits sections the caller may not read', async () => {
      const seller = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['sales_operator']),
      );
      const res = await seller.get('/dashboard');
      expect(res.status).toBe(200);
      expect(res.body.purchasing).toBeNull();
      expect(res.body.sales).not.toBeNull();
      expect(res.body.inventory).not.toBeNull();
    });
  });
});
