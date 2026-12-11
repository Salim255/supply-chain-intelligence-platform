import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import {
  PurchaseOrder,
  PurchaseOrderListItem,
  SupplierListItem,
  WarehouseListItem,
} from '../../core/api/models';
import { Permission } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';
import {
  ColumnDirective,
  DataTableComponent,
  PaginationComponent,
} from '../../shared/components/data-table';
import { FieldErrorComponent, FormErrorComponent } from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { Plus } from '../../shared/icons';
import { ListState } from '../../shared/list-state';
import { MoneyPipe, QuantityPipe } from '../../shared/pipes';
import { ReferenceDataService } from '../../shared/reference-data';

@Component({
  selector: 'app-purchase-orders-list',
  imports: [
    ReactiveFormsModule,
    DatePipe,
    LucideAngularModule,
    PageHeaderComponent,
    StatusBadgeComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    ModalComponent,
    FieldErrorComponent,
    FormErrorComponent,
    MoneyPipe,
    QuantityPipe,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Purchase orders"
        subtitle="Orders placed with suppliers and their receiving progress"
      >
        @if (canWrite) {
          <button class="btn btn-primary" type="button" (click)="openCreate()">
            <lucide-icon [img]="Plus" [size]="16" /> New purchase order
          </button>
        }
      </app-page-header>
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search PO number or supplier…"
            aria-label="Search purchase orders"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by status"
            (change)="list.setFilter('status', $any($event.target).value || undefined)"
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="confirmed">Confirmed</option>
            <option value="partially_received">Partially received</option>
            <option value="received">Received</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          [clickable]="true"
          (rowActivated)="open($event)"
          (retry)="list.load()"
          caption="Purchase orders"
          emptyTitle="No purchase orders"
          emptyMessage="Create a purchase order to buy stock from a supplier."
        >
          <ng-template appColumn="number" header="Number" let-po
            ><strong class="mono">{{ po.number }}</strong></ng-template
          >
          <ng-template appColumn="supplier" header="Supplier" let-po>{{
            po.supplier.name
          }}</ng-template>
          <ng-template appColumn="warehouse" header="Deliver to" let-po
            ><span class="mono">{{ po.warehouse.code }}</span></ng-template
          >
          <ng-template appColumn="date" header="Ordered" let-po>{{
            po.orderDate | date: 'mediumDate'
          }}</ng-template>
          <ng-template appColumn="expected" header="Expected" let-po>{{
            po.expectedDate ? (po.expectedDate | date: 'mediumDate') : '—'
          }}</ng-template>
          <ng-template appColumn="progress" header="Received" align="right" let-po>
            {{ po.unitsReceived | qty }} / {{ po.unitsOrdered | qty }}
          </ng-template>
          <ng-template appColumn="total" header="Total" align="right" let-po>{{
            po.totalAmount | money: po.currency
          }}</ng-template>
          <ng-template appColumn="status" header="Status" let-po
            ><app-status-badge [status]="po.status"
          /></ng-template>
        </app-data-table>
        <app-pagination
          [page]="list.page()"
          [pageSize]="list.pageSize()"
          [total]="list.result()?.total ?? 0"
          [totalPages]="list.result()?.totalPages ?? 1"
          (pageChange)="list.goTo($event)"
        />
      </section>
    </div>

    @if (createOpen()) {
      <app-modal title="New purchase order" (closed)="createOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="po-supplier" class="required">Supplier</label>
              <select id="po-supplier" class="select" formControlName="supplierId">
                <option value="">Select…</option>
                @for (s of suppliers(); track s.id) {
                  <option [value]="s.id">{{ s.code }} · {{ s.name }} ({{ s.currency }})</option>
                }
              </select>
              <app-field-error [control]="form.controls.supplierId" label="Supplier" />
            </div>
            <div class="field span-all">
              <label for="po-warehouse" class="required">Deliver to warehouse</label>
              <select id="po-warehouse" class="select" formControlName="warehouseId">
                <option value="">Select…</option>
                @for (w of warehouses(); track w.id) {
                  <option [value]="w.id">{{ w.code }} · {{ w.name }}</option>
                }
              </select>
              <app-field-error [control]="form.controls.warehouseId" label="Warehouse" />
            </div>
            <div class="field">
              <label for="po-expected">Expected delivery</label>
              <input id="po-expected" class="input" type="date" formControlName="expectedDate" />
            </div>
            <div class="field span-all">
              <label for="po-notes">Notes</label>
              <textarea id="po-notes" class="textarea" formControlName="notes"></textarea>
            </div>
          </div>
          <p class="field-hint">The order is created as a draft. Add lines, then confirm it.</p>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="createOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Create draft
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
})
export class PurchaseOrdersListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly refs = inject(ReferenceDataService);
  readonly canWrite = inject(AuthService).hasPermission(Permission.PurchasingWrite);
  readonly Plus = Plus;
  readonly list = new ListState<PurchaseOrderListItem, { status?: string }>(
    (q) => this.api.get<Page<PurchaseOrderListItem>>('/purchase-orders', q),
    {},
  );
  readonly suppliers = signal<SupplierListItem[]>([]);
  readonly warehouses = signal<WarehouseListItem[]>([]);
  readonly createOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({
    supplierId: ['', Validators.required],
    warehouseId: ['', Validators.required],
    expectedDate: [''],
    notes: [''],
  });

  ngOnInit(): void {
    this.list.load();
  }

  open(po: PurchaseOrderListItem): void {
    void this.router.navigate(['/purchasing/orders', po.id]);
  }

  async openCreate(): Promise<void> {
    this.form.reset();
    this.formError.set(null);
    this.createOpen.set(true);
    const [suppliers, warehouses] = await Promise.all([
      this.refs.activeSuppliers(),
      this.refs.activeWarehouses(),
    ]);
    this.suppliers.set(suppliers);
    this.warehouses.set(warehouses);
    if (warehouses.length === 1) this.form.controls.warehouseId.setValue(warehouses[0].id);
  }

  async create(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    try {
      const po = await firstValueFrom(
        this.api.post<PurchaseOrder>('/purchase-orders', {
          supplierId: v.supplierId,
          warehouseId: v.warehouseId,
          expectedDate: v.expectedDate || undefined,
          notes: v.notes.trim() || undefined,
        }),
      );
      this.toast.success(`${po.number} created as draft`);
      this.createOpen.set(false);
      await this.router.navigate(['/purchasing/orders', po.id]);
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }
}
