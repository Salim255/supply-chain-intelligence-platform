import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PurchaseOrder } from '../../core/api/models';
import { PurchaseOrderDetailComponent } from './purchase-order-detail.component';

const settle = () => new Promise((r) => setTimeout(r));

function order(overrides: Partial<PurchaseOrder> = {}): PurchaseOrder {
  return {
    id: 'po1',
    number: 'PO-000001',
    status: 'partially_received',
    supplier: { id: 's1', code: 'ACME', name: 'Acme Supplies' },
    warehouse: { id: 'w1', code: 'WH-MAIN', name: 'Main' },
    currency: 'EUR',
    orderDate: '2026-12-01',
    expectedDate: null,
    notes: null,
    totalAmount: '5000.0000',
    unitsOrdered: 110,
    unitsReceived: 60,
    createdBy: null,
    confirmedAt: null,
    cancelledAt: null,
    createdAt: '',
    updatedAt: '',
    lines: [
      {
        id: 'l1',
        lineNo: 1,
        productVariantId: 'v1',
        sku: 'SKU-1',
        variantName: 'Standard',
        productName: 'Widget',
        unitOfMeasure: 'EA',
        quantityOrdered: 100,
        quantityReceived: 60,
        quantityRemaining: 40,
        unitPrice: '50.0000',
        lineTotal: '5000.0000',
      },
      {
        id: 'l2',
        lineNo: 2,
        productVariantId: 'v2',
        sku: 'SKU-2',
        variantName: 'Large',
        productName: 'Widget',
        unitOfMeasure: 'EA',
        quantityOrdered: 10,
        quantityReceived: 0,
        quantityRemaining: 10,
        unitPrice: '0.0000',
        lineTotal: '0.0000',
      },
    ],
    receipts: [],
    ...overrides,
  };
}

describe('PurchaseOrderDetailComponent', () => {
  let fixture: ComponentFixture<PurchaseOrderDetailComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PurchaseOrderDetailComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(PurchaseOrderDetailComponent);
    fixture.componentRef.setInput('id', 'po1');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/v1/purchase-orders/po1').flush(order());
    await settle();
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  async function openReceive() {
    const opening = fixture.componentInstance.openReceive();
    http
      .expectOne(
        (r) => r.url === '/api/v1/storage-locations' && r.params.get('warehouseId') === 'w1',
      )
      .flush({ items: [{ id: 'loc1', path: 'A / A-01', warehouseCode: 'WH-MAIN' }], total: 1 });
    await opening;
    fixture.detectChanges();
  }

  it('prefills each open line with its remaining quantity and the first location', async () => {
    await openReceive();
    const rows = fixture.componentInstance.rows.getRawValue();
    expect(rows).toEqual([
      { lineId: 'l1', quantity: 40, storageLocationId: 'loc1' },
      { lineId: 'l2', quantity: 10, storageLocationId: 'loc1' },
    ]);
    expect(fixture.componentInstance.receiveUnits()).toBe(50);
  });

  it('rejects more than the remaining quantity', async () => {
    await openReceive();
    fixture.componentInstance.rows.at(0).controls.quantity.setValue(41);
    expect(fixture.componentInstance.receiveForm.invalid).toBeTrue();
  });

  it('posts only non-zero lines and reuses the operation id when a failed submit is retried', async () => {
    await openReceive();
    fixture.componentInstance.rows.at(1).controls.quantity.setValue(0);
    expect(fixture.componentInstance.receiveUnits()).toBe(40);

    const first = fixture.componentInstance.submitReceipt();
    const req1 = http.expectOne('/api/v1/purchase-orders/po1/receipts');
    expect(req1.request.body.lines).toEqual([
      { purchaseOrderLineId: 'l1', quantity: 40, storageLocationId: 'loc1' },
    ]);
    const operationId = req1.request.body.operationId;
    expect(operationId).toMatch(/^[0-9a-f-]{36}$/);
    req1.flush({ message: 'Network glitch' }, { status: 503, statusText: 'Unavailable' });
    await first;
    expect(fixture.componentInstance.receiveError()).not.toBeNull();

    const retry = fixture.componentInstance.submitReceipt();
    const req2 = http.expectOne('/api/v1/purchase-orders/po1/receipts');
    expect(req2.request.body.operationId).toBe(operationId);
    req2.flush({
      replayed: false,
      receipt: { number: 'GR-000002' },
      purchaseOrder: order({ status: 'partially_received', unitsReceived: 100 }),
    });
    await retry;
    expect(fixture.componentInstance.receiveOpen()).toBeFalse();
    expect(fixture.componentInstance.order()!.unitsReceived).toBe(100);
  });

  it('starts a new operation id each time the dialog is opened', async () => {
    await openReceive();
    const submit = fixture.componentInstance.submitReceipt();
    const first = http.expectOne('/api/v1/purchase-orders/po1/receipts');
    const id1 = first.request.body.operationId;
    first.flush({ receipt: { number: 'GR-1' }, purchaseOrder: order(), replayed: false });
    await submit;

    await openReceive();
    const submit2 = fixture.componentInstance.submitReceipt();
    const second = http.expectOne('/api/v1/purchase-orders/po1/receipts');
    expect(second.request.body.operationId).not.toBe(id1);
    second.flush({ receipt: { number: 'GR-2' }, purchaseOrder: order(), replayed: false });
    await submit2;
  });
});
