import {
  ApiClient,
  createTestApp,
  loggedInClient,
  seedOrganization,
  seedUser,
  SeededOrg,
  TestApp,
} from './support/test-app';

describe('Products, suppliers and warehouses (integration)', () => {
  let t: TestApp;
  let org: SeededOrg;
  let admin: ApiClient;
  let eachUnitId: string;

  beforeAll(async () => {
    t = await createTestApp();
    org = await seedOrganization(t.dataSource, 'CAT');
    admin = await loggedInClient(t.app, org.adminEmail);
    const units = await admin.get('/units-of-measure');
    eachUnitId = units.body.find((u: { code: string }) => u.code === 'EA').id;
  });

  afterAll(() => t.close());

  async function createProduct(client: ApiClient, sku: string, extra: Record<string, unknown> = {}) {
    return client.post('/products', {
      name: `Product ${sku}`,
      variants: [{ sku, name: `Variant ${sku}`, unitOfMeasureId: eachUnitId }],
      ...extra,
    });
  }

  describe('product catalog', () => {
    it('creates a category, a product and SKUs (laptop 16 GB vs 32 GB are different SKUs)', async () => {
      const category = await admin.post('/product-categories', { name: 'Laptops' });
      expect(category.status).toBe(201);
      const product = await admin.post('/products', {
        name: 'Business laptop 14"',
        brand: 'Synthetic Co',
        categoryId: category.body.id,
        variants: [
          {
            sku: 'lap-14-16gb',
            name: 'Laptop 14" 16 GB',
            unitOfMeasureId: eachUnitId,
            attributes: { RAM: '16 GB' },
          },
          {
            sku: 'LAP-14-32GB',
            name: 'Laptop 14" 32 GB',
            unitOfMeasureId: eachUnitId,
            attributes: { RAM: '32 GB' },
          },
        ],
      });
      expect(product.status).toBe(201);
      expect(product.body.category.name).toBe('Laptops');
      expect(product.body.variants.map((v: { sku: string }) => v.sku)).toEqual([
        'LAP-14-16GB',
        'LAP-14-32GB',
      ]);
      expect(product.body.variants[0].unitOfMeasure.code).toBe('EA');

      const search = await admin.get('/products?search=32GB');
      expect(search.body.items.map((p: { id: string }) => p.id)).toContain(product.body.id);
      const filtered = await admin.get(`/products?categoryId=${category.body.id}`);
      expect(filtered.body.total).toBe(1);
    });

    it('rejects duplicate SKU codes within an organization (case-insensitive)', async () => {
      expect((await createProduct(admin, 'DUP-001')).status).toBe(201);
      const duplicate = await createProduct(admin, 'dup-001');
      expect(duplicate.status).toBe(409);
      expect(duplicate.body.message).toMatch(/already exists/);

      const sameRequest = await admin.post('/products', {
        name: 'Twice',
        variants: [
          { sku: 'TWICE-1', name: 'A', unitOfMeasureId: eachUnitId },
          { sku: 'twice-1', name: 'B', unitOfMeasureId: eachUnitId },
        ],
      });
      expect(sameRequest.status).toBe(400);
      // Nothing from the rejected requests was persisted (transaction rolled back).
      expect((await admin.get('/variants?search=TWICE')).body.total).toBe(0);
    });

    it('enforces SKU uniqueness at the database level as well', async () => {
      const [{ product_id }] = await t.dataSource.query(
        `SELECT product_id FROM product_variants WHERE organization_id = $1 AND sku = 'DUP-001'`,
        [org.organizationId],
      );
      await expect(
        t.dataSource.query(
          `INSERT INTO product_variants (organization_id, product_id, sku, name, unit_of_measure_id)
           VALUES ($1, $2, 'DUP-001', 'x', $3)`,
          [org.organizationId, product_id, eachUnitId],
        ),
      ).rejects.toThrow(/uq_product_variants_org_sku/);
    });

    it('allows the same SKU code in a different organization', async () => {
      const other = await seedOrganization(t.dataSource, 'CATB');
      const otherAdmin = await loggedInClient(t.app, other.adminEmail);
      const otherUnit = (await otherAdmin.get('/units-of-measure')).body[0].id;
      const res = await otherAdmin.post('/products', {
        name: 'Other',
        variants: [{ sku: 'DUP-001', name: 'Same code, other tenant', unitOfMeasureId: otherUnit }],
      });
      expect(res.status).toBe(201);
    });

    it('archives products together with their SKUs and blocks new SKUs on archived products', async () => {
      const product = (await createProduct(admin, 'ARCH-1')).body;
      const archived = await admin.post(`/products/${product.id}/archive`);
      expect(archived.body.status).toBe('archived');
      expect(archived.body.variants[0].status).toBe('archived');
      const add = await admin.post(`/products/${product.id}/variants`, {
        sku: 'ARCH-2',
        name: 'x',
        unitOfMeasureId: eachUnitId,
      });
      expect(add.status).toBe(422);
      const activateSku = await admin.post(`/variants/${product.variants[0].id}/activate`);
      expect(activateSku.status).toBe(422);
    });

    it('deletes unused products but refuses to delete products referenced by business records', async () => {
      const unused = (await createProduct(admin, 'UNUSED-1')).body;
      expect((await admin.delete(`/products/${unused.id}`)).status).toBe(204);
      expect((await admin.get(`/products/${unused.id}`)).status).toBe(404);

      const used = (await createProduct(admin, 'USED-1')).body;
      const supplier = await admin.post('/suppliers', { code: 'REF', name: 'Ref supplier', currency: 'EUR' });
      await admin.post(`/suppliers/${supplier.body.id}/products`, {
        productVariantId: used.variants[0].id,
        purchasePrice: '10',
        leadTimeDays: 5,
      });
      const res = await admin.delete(`/products/${used.id}`);
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/archive it instead/);
      expect((await admin.get(`/products/${used.id}`)).status).toBe(200);
    });
  });

  describe('suppliers', () => {
    it('registers a supplier with contacts and a catalog entry (price, lead time, MOQ)', async () => {
      const sku = (await createProduct(admin, 'SUP-SKU-1')).body.variants[0];
      const supplier = await admin.post('/suppliers', {
        code: 'acme',
        name: 'Acme Components (synthetic)',
        email: 'Orders@Acme.example',
        currency: 'eur',
        countryCode: 'de',
      });
      expect(supplier.status).toBe(201);
      expect(supplier.body.code).toBe('ACME');
      expect(supplier.body.currency).toBe('EUR');

      const contact = await admin.post(`/suppliers/${supplier.body.id}/contacts`, {
        name: 'Jordan Example',
        email: 'jordan@acme.example',
        isPrimary: true,
      });
      expect(contact.body.contacts).toHaveLength(1);

      const offer = await admin.post(`/suppliers/${supplier.body.id}/products`, {
        productVariantId: sku.id,
        purchasePrice: '49.9900',
        leadTimeDays: 14,
        minOrderQuantity: 10,
        isPreferred: true,
      });
      expect(offer.status).toBe(201);
      expect(offer.body.products[0]).toMatchObject({
        sku: 'SUP-SKU-1',
        purchasePrice: '49.9900',
        currency: 'EUR',
        leadTimeDays: 14,
        minOrderQuantity: 10,
      });

      const duplicate = await admin.post(`/suppliers/${supplier.body.id}/products`, {
        productVariantId: sku.id,
        purchasePrice: '45',
        leadTimeDays: 7,
      });
      expect(duplicate.status).toBe(409);

      // A second supplier can offer the same SKU at a different price and lead time.
      const second = await admin.post('/suppliers', { code: 'BETA', name: 'Beta Parts', currency: 'EUR' });
      await admin.post(`/suppliers/${second.body.id}/products`, {
        productVariantId: sku.id,
        purchasePrice: '47.50',
        leadTimeDays: 30,
        isPreferred: true,
      });
      const variant = await admin.get(`/variants/${sku.id}`);
      expect(variant.body.suppliers).toHaveLength(2);
      expect(variant.body.suppliers.filter((s: { isPreferred: boolean }) => s.isPreferred)).toHaveLength(1);

      const search = await admin.get('/suppliers?search=acme');
      expect(search.body.items[0]).toMatchObject({
        code: 'ACME',
        productCount: 1,
        primaryContact: 'Jordan Example',
      });
    });

    it('validates money and lead time inputs', async () => {
      const supplier = await admin.post('/suppliers', { code: 'VAL', name: 'Validation', currency: 'EUR' });
      const sku = (await createProduct(admin, 'VAL-1')).body.variants[0];
      const bad = await admin.post(`/suppliers/${supplier.body.id}/products`, {
        productVariantId: sku.id,
        purchasePrice: '12.34567',
        leadTimeDays: -1,
      });
      expect(bad.status).toBe(400);
      expect(bad.body.details.errors.join(' ')).toMatch(/purchasePrice/);
    });
  });

  describe('warehouses and storage locations', () => {
    let warehouseId: string;

    it('creates a warehouse with a location hierarchy', async () => {
      const wh = await admin.post('/warehouses', { code: 'wh-main', name: 'Main DC', countryCode: 'nl' });
      expect(wh.status).toBe(201);
      expect(wh.body.code).toBe('WH-MAIN');
      warehouseId = wh.body.id;
      const zone = await admin.post(`/warehouses/${warehouseId}/locations`, {
        code: 'Z-A',
        name: 'Zone A',
        locationType: 'zone',
      });
      const zoneId = zone.body.locations[0].id;
      const bin = await admin.post(`/warehouses/${warehouseId}/locations`, {
        code: 'A-01',
        name: 'Bin A-01',
        parentId: zoneId,
      });
      expect(bin.status).toBe(201);
      const binView = bin.body.locations.find((l: { code: string }) => l.code === 'A-01');
      expect(binView.path).toBe('Z-A / A-01');
      expect(binView.depth).toBe(1);

      const dupCode = await admin.post(`/warehouses/${warehouseId}/locations`, { code: 'a-01', name: 'Dup' });
      expect(dupCode.status).toBe(409);
    });

    it('rejects circular location hierarchies (application and database level)', async () => {
      const wh = (await admin.get(`/warehouses/${warehouseId}`)).body;
      const zone = wh.locations.find((l: { code: string }) => l.code === 'Z-A');
      const bin = wh.locations.find((l: { code: string }) => l.code === 'A-01');
      const cycle = await admin.patch(`/warehouses/${warehouseId}/locations/${zone.id}`, {
        parentId: bin.id,
      });
      expect(cycle.status).toBe(422);
      expect(cycle.body.message).toMatch(/circular/);
      const self = await admin.patch(`/warehouses/${warehouseId}/locations/${zone.id}`, {
        parentId: zone.id,
      });
      expect(self.status).toBe(422);

      await expect(
        t.dataSource.query(`UPDATE storage_locations SET parent_id = $1 WHERE id = $2`, [bin.id, zone.id]),
      ).rejects.toThrow(/circular/);
    });

    it('rejects parents from another warehouse', async () => {
      const other = await admin.post('/warehouses', { code: 'WH-2', name: 'Second' });
      const otherLoc = await admin.post(`/warehouses/${other.body.id}/locations`, { code: 'X-1', name: 'X' });
      const res = await admin.post(`/warehouses/${warehouseId}/locations`, {
        code: 'B-01',
        name: 'Wrong parent',
        parentId: otherLoc.body.locations[0].id,
      });
      expect(res.status).toBe(422);
      expect(res.body.message).toMatch(/same warehouse/);
    });

    it('does not archive a location that still has active child locations', async () => {
      const wh = (await admin.get(`/warehouses/${warehouseId}`)).body;
      const zone = wh.locations.find((l: { code: string }) => l.code === 'Z-A');
      const res = await admin.post(`/warehouses/${warehouseId}/locations/${zone.id}/archive`);
      expect(res.status).toBe(422);
    });
  });

  describe('authorization and tenant isolation', () => {
    it('read-only analysts can read but not modify the catalog', async () => {
      const analyst = await loggedInClient(
        t.app,
        await seedUser(t.dataSource, org.organizationId, ['read_only_analyst']),
      );
      expect((await analyst.get('/products')).status).toBe(200);
      expect((await analyst.get('/suppliers')).status).toBe(200);
      expect((await createProduct(analyst, 'NOPE-1')).status).toBe(403);
      expect((await analyst.post('/warehouses', { code: 'NOPE', name: 'x' })).status).toBe(403);
      expect((await analyst.post('/suppliers', { code: 'NOPE', name: 'x', currency: 'EUR' })).status).toBe(
        403,
      );
    });

    it('never exposes or modifies another organization’s records', async () => {
      const product = (await createProduct(admin, 'ISO-1')).body;
      const supplier = (await admin.post('/suppliers', { code: 'ISO', name: 'Iso', currency: 'EUR' })).body;
      const warehouse = (await admin.get('/warehouses')).body.items[0];

      const intruderOrg = await seedOrganization(t.dataSource, 'INTR');
      const intruder = await loggedInClient(t.app, intruderOrg.adminEmail);
      expect((await intruder.get(`/products/${product.id}`)).status).toBe(404);
      expect((await intruder.get(`/variants/${product.variants[0].id}`)).status).toBe(404);
      expect((await intruder.patch(`/products/${product.id}`, { name: 'hacked' })).status).toBe(404);
      expect((await intruder.get(`/suppliers/${supplier.id}`)).status).toBe(404);
      expect((await intruder.get(`/warehouses/${warehouse.id}`)).status).toBe(404);
      expect(
        (await intruder.post(`/warehouses/${warehouse.id}/locations`, { code: 'X', name: 'x' })).status,
      ).toBe(404);
      expect((await intruder.get('/products?search=ISO-1')).body.total).toBe(0);

      // Referencing a foreign SKU from the intruder's own supplier is rejected too.
      const ownSupplier = (await intruder.post('/suppliers', { code: 'OWN', name: 'Own', currency: 'EUR' }))
        .body;
      const res = await intruder.post(`/suppliers/${ownSupplier.id}/products`, {
        productVariantId: product.variants[0].id,
        purchasePrice: '1',
        leadTimeDays: 1,
      });
      expect(res.status).toBe(400);
      expect((await admin.get(`/products/${product.id}`)).body.name).toBe('Product ISO-1');
    });

    it('records audit events for catalog changes', async () => {
      const events = await admin.get('/audit-events?entityType=product&pageSize=100');
      expect(events.body.items.map((e: { action: string }) => e.action)).toEqual(
        expect.arrayContaining(['product.created', 'product.archived', 'product.deleted']),
      );
    });
  });
});
