import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SalesOrder } from '../../core/api/models';
import { SalesOrderDetailComponent } from './sales-order-detail.component';

const settle = () => new Promise((r) => setTimeout(r));

function order(overrides: Partial<SalesOrder> = {}): SalesOrder {
  return {
    id: 'so1',
    number: 'SO-000001',
    status: 'draft',
    customer: { id: 'c1', code: 'NORTH', name: 'Northwind Retail' },
    shippingAddress: {
      id: 'a1',
      label: null,
      line1: '1 Example Street',
      city: 'Utrecht',
      countryCode: 'NL',
    },
    currency: 'EUR',
    orderDate: '2026-12-01',
    requestedDate: null,
    customerReference: null,
    notes: null,
    totalAmount: '639.2000',
    createdBy: null,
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
        quantity: 8,
        unitPrice: '79.9000',
        lineTotal: '639.2000',
        availableNow: 5,
        availability: 'partial',
      },
    ],
    ...overrides,
  };
}

describe('SalesOrderDetailComponent', () => {
  let fixture: ComponentFixture<SalesOrderDetailComponent>;
  let http: HttpTestingController;

  async function render(so: SalesOrder) {
    fixture = TestBed.createComponent(SalesOrderDetailComponent);
    fixture.componentRef.setInput('id', 'so1');
    fixture.detectChanges();
    http.expectOne('/api/v1/sales-orders/so1').flush(so);
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SalesOrderDetailComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('explains that drafts do not reserve stock and shows line availability', async () => {
    const el = await render(order());
    expect(el.querySelector('[role="note"]')?.textContent).toContain('do not reserve');
    expect(el.textContent).toContain('Partly in stock');
  });

  it('requires a unit price before posting a line', async () => {
    await render(order());
    const c = fixture.componentInstance;
    c.pickVariant({ id: 'v2' } as never);
    c.lineForm.controls.quantity.setValue(2);
    await c.addLine();
    http.expectNone('/api/v1/sales-orders/so1/lines');
    expect(c.lineForm.controls.unitPrice.hasError('required')).toBeTrue();

    c.lineForm.controls.unitPrice.setValue('12.50');
    const adding = c.addLine();
    const req = http.expectOne('/api/v1/sales-orders/so1/lines');
    expect(req.request.body).toEqual({ productVariantId: 'v2', quantity: 2, unitPrice: '12.50' });
    req.flush(order());
    await adding;
  });

  it('is read-only once cancelled', async () => {
    const el = await render(order({ status: 'cancelled' }));
    expect(el.querySelector('form.add-line')).toBeNull();
    expect(el.querySelector('[role="note"]')).toBeNull();
    expect(el.textContent).not.toContain('Partly in stock');
  });
});
