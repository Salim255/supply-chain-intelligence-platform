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

interface Fixture {
  variantId: string;
  sku: string;
  supplierId: string;
  warehouseId: string;
  binA: string;
  binB: string;
}

describe('Inventory and purchasing (integration)', () => {
  let t: TestApp;
  let org: SeededOrg;
  let admin: ApiClient;
  let fx: Fixture;

  async function setup(client: ApiClient, price = '50.00'): Promise<Fixture> {
    const units = await client.get('/units-of-measure');
    const ea = units.body.find((u: { code: string }) => u.code === 'EA').id;
    const sku = `SKU-${uniqueSuffix()}`;
    const product = await client.post('/products', {
      name: `Product ${sku}`,
      variants: [{ sku, name: 'Standard', unitOfMeasureId: ea }],
    });
    expect(product.status).toBe(201);
    const variantId = product.body.variants[0].id;
    const supplier = await client.post('/suppliers', {
      code: `S-${uniqueSuffix()}`,
      name: 'Synthetic Supplier',
      currency: 'EUR',
      paymentTermsDays: 30,
    });
    expect(supplier.status).toBe(201);
    await client.post(`/suppliers/${supplier.body.id}/products`, {
      productVariantId: variantId,
      purchasePrice: price,
      leadTimeDays: 7,
      minOrderQuantity: 1,
    });
    const wh = await client.post('/warehouses', { code: `WH-${uniqueSuffix()}`, name: 'Main warehouse' });
    expect(wh.status).toBe(201);
    const a = await client.post(`/warehouses/${wh.body.id}/locations`, { code: 'A-01', name: 'Bin A-01' });
    const b = await client.post(`/warehouses/${wh.body.id}/locations`, { code: 'B-01', name: 'Bin B-01' });
    const loc = (code: string) => b.body.locations.find((l: { code: string }) => l.code === code).id;
    expect(a.status).toBe(201);
    return {
      variantId,
      sku,
      supplierId: supplier.body.id,
      warehouseId: wh.body.id,
      binA: loc('A-01'),
      binB: loc('B-01'),
    };
  }

  const adjust = (client: ApiClient, body: Record<string, unknown>) =>
    client.post('/inventory/adjustments', { operationId: randomUUID(), ...body });

  async function onHand(client: ApiClient, variantId: string, locationId: string): Promise<number> {
    const res = await client.get(
      `/inventory/balances?productVariantId=${variantId}&storageLocationId=${locationId}&includeZero=true`,
    );
    return res.body.items[0]?.onHand ?? 0;
  }

  async function confirmedOrder(client: ApiClient, f: Fixture, quantity: number, unitPrice?: string) {
    const po = await client.post('/purchase-orders', {
      supplierId: f.supplierId,
      warehouseId: f.warehouseId,
      lines: [{ productVariantId: f.variantId, quantity, ...(unitPrice ? { unitPrice } : {}) }],
    });
    expect(po.status).toBe(201);
    const confirmed = await client.post(`/purchase-orders/${po.body.id}/confirm`);
    expect(confirmed.status).toBe(200);
    return confirmed.body;
  }

  beforeAll(async () => {
    t = await createTestApp();
    org = await seedOrganization(t.dataSource, 'INV');
    admin = await loggedInClient(t.app, org.adminEmail);
    fx = await setup(admin);
  });

  afterAll(() => t.close());

  describe('inventory ledger', () => {
    it('records opening stock as a movement and a balance', async () => {
      const res = await adjust(admin, {
        kind: 'opening_stock',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: 25,
      });
      expect(res.status).toBe(201);
      expect(res.body.replayed).toBe(false);
      expect(res.body.movements).toHaveLength(1);
      expect(res.body.movements[0]).toMatchObject({
        movementType: 'opening_stock',
        quantity: 25,
        balanceAfter: 25,
      });
      expect(await onHand(admin, fx.variantId, fx.binB)).toBe(25);
    });

    it('rejects changes that would make stock negative and leaves the balance untouched', async () => {
      const res = await adjust(admin, {
        kind: 'adjustment',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: -26,
        reason: 'Damaged',
      });
      expect(res.status).toBe(422);
      expect(res.body.error).toBe('BUSINESS_RULE_VIOLATION');
      expect(res.body.message).toMatch(/Insufficient stock/);
      expect(await onHand(admin, fx.variantId, fx.binB)).toBe(25);
    });

    it('requires a reason for corrections and validates direction per kind', async () => {
      const noReason = await adjust(admin, {
        kind: 'adjustment',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: -1,
      });
      expect(noReason.status).toBe(422);
      expect(noReason.body.details.rule).toBe('reason_required');
      const positiveIssue = await adjust(admin, {
        kind: 'issue',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: 2,
      });
      expect(positiveIssue.status).toBe(422);
      const fractional = await adjust(admin, {
        kind: 'issue',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: -1.5,
      });
      expect(fractional.status).toBe(400);
    });

    it('is idempotent: a retried request with the same operation id does not move stock twice', async () => {
      const body = {
        operationId: randomUUID(),
        kind: 'adjustment',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: -5,
        reason: 'Cycle count',
      };
      const first = await admin.post('/inventory/adjustments', body);
      const retry = await admin.post('/inventory/adjustments', body);
      expect(first.status).toBe(201);
      expect(retry.status).toBe(200);
      expect(retry.body.replayed).toBe(true);
      expect(retry.body.id).toBe(first.body.id);
      expect(await onHand(admin, fx.variantId, fx.binB)).toBe(20);

      const reused = await admin.post('/inventory/adjustments', { ...body, quantity: -6 });
      expect(reused.status).toBe(409);
      expect(await onHand(admin, fx.variantId, fx.binB)).toBe(20);
    });

    it('handles concurrent duplicates of the same operation exactly once', async () => {
      const body = {
        operationId: randomUUID(),
        kind: 'issue',
        productVariantId: fx.variantId,
        storageLocationId: fx.binB,
        quantity: -1,
      };
      const results = await Promise.all([1, 2, 3].map(() => admin.post('/inventory/adjustments', body)));
      expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await onHand(admin, fx.variantId, fx.binB)).toBe(19);
    });

    it('stock movements are immutable at the database level', async () => {
      await expect(t.dataSource.query(`UPDATE stock_movements SET quantity = 999`)).rejects.toThrow(
        /immutable/,
      );
      await expect(t.dataSource.query(`DELETE FROM stock_movements`)).rejects.toThrow(/immutable/);
    });

    it('lists movements newest first with running balances', async () => {
      const res = await admin.get(`/inventory/movements?productVariantId=${fx.variantId}`);
      expect(res.status).toBe(200);
      expect(
        res.body.items.map((m: { quantity: number; balanceAfter: number }) => [m.quantity, m.balanceAfter]),
      ).toEqual([
        [-1, 19],
        [-5, 20],
        [25, 25],
      ]);
    });
  });

  describe('purchasing and receiving', () => {
    let poId: string;
    let lineId: string;

    it('creates a draft order priced from the supplier catalog with exact totals (100 × EUR 50 = 5,000)', async () => {
      const po = await admin.post('/purchase-orders', {
        supplierId: fx.supplierId,
        warehouseId: fx.warehouseId,
        expectedDate: '2099-01-31',
        lines: [{ productVariantId: fx.variantId, quantity: 100 }],
      });
      expect(po.status).toBe(201);
      expect(po.body).toMatchObject({
        status: 'draft',
        currency: 'EUR',
        totalAmount: '5000.0000',
        expectedDate: '2099-01-31',
      });
      expect(po.body.number).toMatch(/^PO-\d{6}$/);
      expect(po.body.lines[0]).toMatchObject({
        quantityOrdered: 100,
        unitPrice: '50.0000',
        lineTotal: '5000.0000',
      });
      poId = po.body.id;
      lineId = po.body.lines[0].id;
    });

    it('cannot receive a draft order', async () => {
      const res = await admin.post(`/purchase-orders/${poId}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: lineId, quantity: 1, storageLocationId: fx.binA }],
      });
      expect(res.status).toBe(422);
    });

    it('confirms the order, after which lines are frozen', async () => {
      const res = await admin.post(`/purchase-orders/${poId}/confirm`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('confirmed');
      const edit = await admin.patch(`/purchase-orders/${poId}/lines/${lineId}`, { quantity: 5 });
      expect(edit.status).toBe(422);
    });

    it('receives 60 then 40: partially received, then fully received, stock 100', async () => {
      const first = await admin.post(`/purchase-orders/${poId}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: lineId, quantity: 60, storageLocationId: fx.binA }],
      });
      expect(first.status).toBe(201);
      expect(first.body.receipt.number).toMatch(/^GR-\d{6}$/);
      expect(first.body.receipt.totalAmount).toBe('3000.0000');
      expect(first.body.purchaseOrder.status).toBe('partially_received');
      expect(first.body.purchaseOrder.lines[0]).toMatchObject({
        quantityReceived: 60,
        quantityRemaining: 40,
      });
      expect(await onHand(admin, fx.variantId, fx.binA)).toBe(60);

      const over = await admin.post(`/purchase-orders/${poId}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: lineId, quantity: 41, storageLocationId: fx.binA }],
      });
      expect(over.status).toBe(422);
      expect(over.body.message).toMatch(/only 40 remaining/);
      expect(await onHand(admin, fx.variantId, fx.binA)).toBe(60);

      const second = await admin.post(`/purchase-orders/${poId}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: lineId, quantity: 40, storageLocationId: fx.binA }],
      });
      expect(second.status).toBe(201);
      expect(second.body.purchaseOrder.status).toBe('received');
      expect(second.body.purchaseOrder.totalAmount).toBe('5000.0000');
      expect(second.body.purchaseOrder.receipts).toHaveLength(2);
      expect(await onHand(admin, fx.variantId, fx.binA)).toBe(100);

      const movements = await admin.get(
        `/inventory/movements?productVariantId=${fx.variantId}&movementType=receipt`,
      );
      expect(movements.body.items.map((m: { quantity: number }) => m.quantity)).toEqual([40, 60]);
      expect(movements.body.items[0].referenceNumber).toBe(second.body.receipt.number);

      const after = await admin.post(`/purchase-orders/${poId}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: lineId, quantity: 1, storageLocationId: fx.binA }],
      });
      expect(after.status).toBe(422);
    });

    it('replays a retried receipt without receiving twice', async () => {
      const po = await confirmedOrder(admin, fx, 10);
      const body = {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: po.lines[0].id, quantity: 4, storageLocationId: fx.binA }],
      };
      const before = await onHand(admin, fx.variantId, fx.binA);
      const first = await admin.post(`/purchase-orders/${po.id}/receipts`, body);
      const retry = await admin.post(`/purchase-orders/${po.id}/receipts`, body);
      expect(first.status).toBe(201);
      expect(retry.status).toBe(200);
      expect(retry.body.replayed).toBe(true);
      expect(retry.body.receipt.id).toBe(first.body.receipt.id);
      expect(await onHand(admin, fx.variantId, fx.binA)).toBe(before + 4);
    });

    it('serialises concurrent receipts so the order is never over-received', async () => {
      const po = await confirmedOrder(admin, fx, 100);
      const before = await onHand(admin, fx.variantId, fx.binA);
      const results = await Promise.all(
        [60, 60].map((quantity) =>
          admin.post(`/purchase-orders/${po.id}/receipts`, {
            operationId: randomUUID(),
            lines: [{ purchaseOrderLineId: po.lines[0].id, quantity, storageLocationId: fx.binA }],
          }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
      expect(await onHand(admin, fx.variantId, fx.binA)).toBe(before + 60);
      const order = await admin.get(`/purchase-orders/${po.id}`);
      expect(order.body.lines[0].quantityReceived).toBe(60);
    });

    it('rejects receiving into a location of another warehouse', async () => {
      const otherWh = await admin.post('/warehouses', { code: `WH-${uniqueSuffix()}`, name: 'Other' });
      const otherLoc = await admin.post(`/warehouses/${otherWh.body.id}/locations`, {
        code: 'X-01',
        name: 'X',
      });
      const po = await confirmedOrder(admin, fx, 5);
      const res = await admin.post(`/purchase-orders/${po.id}/receipts`, {
        operationId: randomUUID(),
        lines: [
          {
            purchaseOrderLineId: po.lines[0].id,
            quantity: 5,
            storageLocationId: otherLoc.body.locations[0].id,
          },
        ],
      });
      expect(res.status).toBe(422);
    });

    it('uses exact decimal arithmetic (3 × 0.10 = 0.30, 7 × 19.99 = 139.93)', async () => {
      const a = await admin.post('/purchase-orders', {
        supplierId: fx.supplierId,
        warehouseId: fx.warehouseId,
        lines: [{ productVariantId: fx.variantId, quantity: 3, unitPrice: '0.1' }],
      });
      expect(a.body.totalAmount).toBe('0.3000');
      const line = a.body.lines[0].id;
      const b = await admin.patch(`/purchase-orders/${a.body.id}/lines/${line}`, {
        quantity: 7,
        unitPrice: '19.99',
      });
      expect(b.body.totalAmount).toBe('139.9300');
      const bad = await admin.post(`/purchase-orders/${a.body.id}/lines`, {
        productVariantId: fx.variantId,
        quantity: 1,
        unitPrice: '1.23456',
      });
      expect(bad.status).toBe(400);
    });

    it('cancels only orders with nothing received', async () => {
      const draft = await admin.post('/purchase-orders', {
        supplierId: fx.supplierId,
        warehouseId: fx.warehouseId,
      });
      expect((await admin.post(`/purchase-orders/${draft.body.id}/cancel`)).body.status).toBe('cancelled');
      expect((await admin.post(`/purchase-orders/${poId}/cancel`)).status).toBe(422);
      expect((await admin.post(`/purchase-orders/${draft.body.id}/confirm`)).status).toBe(422);
    });

    it('reconciliation confirms every balance equals its movement history', async () => {
      const res = await admin.get('/inventory/reconciliation');
      expect(res.status).toBe(200);
      expect(res.body.consistent).toBe(true);
      expect(res.body.balancesChecked).toBeGreaterThanOrEqual(2);
      expect(res.body.issues).toEqual([]);
    });
  });

  describe('archival guards', () => {
    it('blocks archiving a warehouse or location that holds stock', async () => {
      const loc = await admin.post(`/warehouses/${fx.warehouseId}/locations/${fx.binA}/archive`);
      expect(loc.status).toBe(422);
      expect(loc.body.message).toMatch(/still holds stock/);
      const wh = await admin.post(`/warehouses/${fx.warehouseId}/archive`);
      expect(wh.status).toBe(422);
    });

    it('allows archiving once the stock has been issued out', async () => {
      const f = await setup(admin);
      await adjust(admin, {
        kind: 'opening_stock',
        productVariantId: f.variantId,
        storageLocationId: f.binA,
        quantity: 3,
      });
      expect((await admin.post(`/warehouses/${f.warehouseId}/locations/${f.binA}/archive`)).status).toBe(422);
      await adjust(admin, {
        kind: 'issue',
        productVariantId: f.variantId,
        storageLocationId: f.binA,
        quantity: -3,
      });
      expect((await admin.post(`/warehouses/${f.warehouseId}/locations/${f.binA}/archive`)).status).toBe(200);
      const intoArchived = await adjust(admin, {
        kind: 'opening_stock',
        productVariantId: f.variantId,
        storageLocationId: f.binA,
        quantity: 1,
      });
      expect(intoArchived.status).toBe(422);
    });

    it('shows stock figures in the warehouse list', async () => {
      const res = await admin.get(
        `/warehouses?search=${encodeURIComponent((await admin.get(`/warehouses/${fx.warehouseId}`)).body.code)}`,
      );
      expect(res.body.items[0].onHandUnits).toBeGreaterThan(0);
      expect(res.body.items[0].skuCount).toBe(1);
    });
  });

  describe('authorization and tenant isolation', () => {
    it('read-only analysts can view stock but cannot adjust it or receive goods', async () => {
      const analyst = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['read_only_analyst']),
      );
      expect((await analyst.get('/inventory/balances')).status).toBe(200);
      const res = await adjust(analyst, {
        kind: 'opening_stock',
        productVariantId: fx.variantId,
        storageLocationId: fx.binA,
        quantity: 1,
      });
      expect(res.status).toBe(403);
      const po = await confirmedOrder(admin, fx, 1);
      const receipt = await analyst.post(`/purchase-orders/${po.id}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: po.lines[0].id, quantity: 1, storageLocationId: fx.binA }],
      });
      expect(receipt.status).toBe(403);
    });

    it('warehouse operators can receive goods but cannot create purchase orders', async () => {
      const operator = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['warehouse_operator']),
      );
      const po = await confirmedOrder(admin, fx, 2);
      const receipt = await operator.post(`/purchase-orders/${po.id}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: po.lines[0].id, quantity: 2, storageLocationId: fx.binA }],
      });
      expect(receipt.status).toBe(201);
      const create = await operator.post('/purchase-orders', {
        supplierId: fx.supplierId,
        warehouseId: fx.warehouseId,
      });
      expect(create.status).toBe(403);
    });

    it("another organization cannot see or post against this organization's data", async () => {
      const other = await seedOrganization(t.dataSource, 'OTH');
      const outsider = await loggedInClient(t.app, other.adminEmail);
      const po = await confirmedOrder(admin, fx, 1);
      expect((await outsider.get(`/purchase-orders/${po.id}`)).status).toBe(404);
      expect((await outsider.get('/inventory/balances')).body.total).toBe(0);
      const res = await adjust(outsider, {
        kind: 'opening_stock',
        productVariantId: fx.variantId,
        storageLocationId: fx.binA,
        quantity: 1,
      });
      expect(res.status).toBe(404);
      const receipt = await outsider.post(`/purchase-orders/${po.id}/receipts`, {
        operationId: randomUUID(),
        lines: [{ purchaseOrderLineId: po.lines[0].id, quantity: 1, storageLocationId: fx.binA }],
      });
      expect(receipt.status).toBe(404);
    });
  });
});
