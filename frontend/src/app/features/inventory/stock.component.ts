import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import {
  Adjustment,
  Balance,
  LocationOption,
  Reconciliation,
  Variant,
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
import {
  FieldErrorComponent,
  FormErrorComponent,
  integerValidator,
} from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent } from '../../shared/components/page';
import { SkuPickerComponent } from '../../shared/components/sku-picker';
import { Scale, ShieldCheck } from '../../shared/icons';
import { ListState } from '../../shared/list-state';
import { QuantityPipe } from '../../shared/pipes';
import { newOperationId, ReferenceDataService } from '../../shared/reference-data';

type Kind = 'opening_stock' | 'adjustment' | 'issue';

@Component({
  selector: 'app-stock',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    LucideAngularModule,
    PageHeaderComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    ModalComponent,
    FieldErrorComponent,
    FormErrorComponent,
    SkuPickerComponent,
    QuantityPipe,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Stock on hand"
        subtitle="Physical, reserved, blocked and available quantities per SKU and storage location"
      >
        <button
          class="btn btn-secondary"
          type="button"
          (click)="reconcile()"
          [disabled]="reconciling()"
        >
          <lucide-icon [img]="ShieldCheck" [size]="16" /> Reconcile ledger
        </button>
        @if (canAdjust) {
          <button class="btn btn-primary" type="button" (click)="openAdjust()">
            <lucide-icon [img]="Scale" [size]="16" /> Adjust stock
          </button>
        }
      </app-page-header>

      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search SKU or product…"
            aria-label="Search stock"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by warehouse"
            (change)="list.setFilter('warehouseId', $any($event.target).value || undefined)"
          >
            <option value="">All warehouses</option>
            @for (w of warehouses(); track w.id) {
              <option [value]="w.id">{{ w.code }} · {{ w.name }}</option>
            }
          </select>
          <label class="checkbox">
            <input
              type="checkbox"
              (change)="list.setFilter('includeZero', $any($event.target).checked || undefined)"
            />
            Show empty locations
          </label>
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          (retry)="list.load()"
          caption="Stock on hand"
          emptyTitle="No stock"
          emptyMessage="Receive a purchase order or record opening stock to see balances here."
        >
          <ng-template appColumn="sku" header="SKU" let-b>
            <a class="mono" [routerLink]="['/products', b.productId]">{{ b.sku }}</a>
            <div class="subtle">{{ b.productName }} · {{ b.variantName }}</div>
          </ng-template>
          <ng-template appColumn="location" header="Location" let-b>
            <a [routerLink]="['/warehouses', b.warehouseId]" class="mono">{{ b.warehouseCode }}</a>
            <span class="subtle mono"> / {{ b.locationPath }}</span>
          </ng-template>
          <ng-template appColumn="onHand" header="On hand" align="right" let-b>
            <strong>{{ b.onHand | qty }}</strong> <span class="subtle">{{ b.unitOfMeasure }}</span>
          </ng-template>
          <ng-template appColumn="reserved" header="Reserved" align="right" let-b>{{
            b.reserved | qty
          }}</ng-template>
          <ng-template appColumn="blocked" header="Blocked" align="right" let-b>{{
            b.blocked | qty
          }}</ng-template>
          <ng-template appColumn="available" header="Available" align="right" let-b>
            <span [class.text-danger]="b.available <= 0">{{ b.available | qty }}</span>
          </ng-template>
          <ng-template appColumn="updated" header="Last change" align="right" let-b>
            <span class="subtle">{{ b.updatedAt | date: 'medium' }}</span>
          </ng-template>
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

    @if (adjustOpen()) {
      <app-modal title="Adjust stock" width="600px" (closed)="adjustOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="submitAdjust()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="adj-kind" class="required">Type</label>
              <select id="adj-kind" class="select" formControlName="kind">
                <option value="opening_stock">Opening stock — initial quantity at go-live</option>
                <option value="adjustment">
                  Correction — count difference, damage, found stock
                </option>
                <option value="issue">Issue — stock taken out for use</option>
              </select>
            </div>
            <div class="field span-all">
              <label for="adj-sku" class="required">SKU</label>
              <app-sku-picker inputId="adj-sku" (selected)="pickVariant($event)" />
              @if (form.touched && !form.controls.productVariantId.value) {
                <span class="field-error">Select a SKU.</span>
              }
            </div>
            <div class="field">
              <label for="adj-warehouse" class="required">Warehouse</label>
              <select
                id="adj-warehouse"
                class="select"
                formControlName="warehouseId"
                (change)="loadLocations()"
              >
                <option value="">Select…</option>
                @for (w of warehouses(); track w.id) {
                  <option [value]="w.id">{{ w.code }} · {{ w.name }}</option>
                }
              </select>
              <app-field-error [control]="form.controls.warehouseId" label="Warehouse" />
            </div>
            <div class="field">
              <label for="adj-location" class="required">Location</label>
              <select
                id="adj-location"
                class="select"
                formControlName="storageLocationId"
                (change)="loadCurrent()"
              >
                <option value="">Select…</option>
                @for (l of locations(); track l.id) {
                  <option [value]="l.id">{{ l.path }}</option>
                }
              </select>
              <app-field-error [control]="form.controls.storageLocationId" label="Location" />
            </div>
            @if (form.controls.kind.value === 'adjustment') {
              <div class="field">
                <label for="adj-direction" class="required">Direction</label>
                <select id="adj-direction" class="select" formControlName="direction">
                  <option value="in">Add to stock</option>
                  <option value="out">Remove from stock</option>
                </select>
              </div>
            }
            <div class="field">
              <label for="adj-qty" class="required">Quantity</label>
              <input
                id="adj-qty"
                class="input input-number"
                type="number"
                min="1"
                step="1"
                formControlName="quantity"
              />
              <app-field-error [control]="form.controls.quantity" label="Quantity" />
            </div>
            <div class="field span-all">
              <label for="adj-reason" [class.required]="form.controls.kind.value === 'adjustment'"
                >Reason</label
              >
              <input
                id="adj-reason"
                class="input"
                formControlName="reason"
                placeholder="e.g. Cycle count 2026-12"
              />
              @if (reasonMissing()) {
                <span class="field-error">A reason is required for corrections.</span>
              }
            </div>
          </div>
          @if (current() !== null) {
            <p class="preview">
              Currently on hand: <strong>{{ current()! | qty }}</strong>
              @if (signedQuantity() !== 0) {
                → after this change:
                <strong [class.text-danger]="current()! + signedQuantity() < 0">{{
                  current()! + signedQuantity() | qty
                }}</strong>
              }
            </p>
          }
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="adjustOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Post adjustment
            </button>
          </div>
        </form>
      </app-modal>
    }

    @if (reconciliation(); as r) {
      <app-modal title="Ledger reconciliation" (closed)="reconciliation.set(null)">
        @if (r.consistent) {
          <div class="alert alert-success" role="status">
            All {{ r.balancesChecked }} balances match the {{ r.movementsChecked }} recorded stock
            movements.
          </div>
        } @else {
          <div class="alert alert-danger" role="alert">
            {{ r.issues.length }} balance(s) differ from the movement ledger.
          </div>
          <ul class="issues">
            @for (i of r.issues; track i.key) {
              <li>
                <strong>{{ i.label }}</strong>: on hand {{ i.onHand }}, ledger total
                {{ i.movementTotal }} ({{ i.problem }})
              </li>
            }
          </ul>
        }
        <p class="subtle">Checked {{ r.checkedAt | date: 'medium' }}</p>
        <div class="form-actions">
          <button type="button" class="btn btn-primary" (click)="reconciliation.set(null)">
            Close
          </button>
        </div>
      </app-modal>
    }
  `,
  styles: `
    .preview {
      margin-top: var(--space-4);
      padding: var(--space-3);
      border-radius: var(--radius-md);
      background: var(--color-surface-sunken);
    }
    .issues {
      margin: var(--space-3) 0;
      padding-left: var(--space-5);
    }
  `,
})
export class StockComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly refs = inject(ReferenceDataService);
  readonly canAdjust = inject(AuthService).hasPermission(Permission.InventoryAdjust);
  readonly Scale = Scale;
  readonly ShieldCheck = ShieldCheck;

  readonly list = new ListState<Balance, { warehouseId?: string; includeZero?: boolean }>(
    (q) => this.api.get<Page<Balance>>('/inventory/balances', q),
    {},
  );
  readonly warehouses = signal<WarehouseListItem[]>([]);
  readonly locations = signal<LocationOption[]>([]);
  readonly current = signal<number | null>(null);
  readonly adjustOpen = signal(false);
  readonly saving = signal(false);
  readonly reconciling = signal(false);
  readonly formError = signal<ApiError | null>(null);
  readonly reconciliation = signal<Reconciliation | null>(null);
  private readonly picker = viewChild(SkuPickerComponent);
  private operationId = newOperationId();

  readonly form = inject(NonNullableFormBuilder).group({
    kind: ['opening_stock' as Kind],
    productVariantId: ['', Validators.required],
    warehouseId: ['', Validators.required],
    storageLocationId: ['', Validators.required],
    direction: ['out' as 'in' | 'out'],
    quantity: [1, [Validators.required, Validators.min(1), integerValidator]],
    reason: [''],
  });
  private readonly formValue = signal(this.form.getRawValue());

  /** Signed change implied by the form (issues and removals are negative). */
  readonly signedQuantity = computed(() => {
    const v = this.formValue();
    const qty = Number(v.quantity) || 0;
    const negative = v.kind === 'issue' || (v.kind === 'adjustment' && v.direction === 'out');
    return negative ? -qty : qty;
  });
  readonly reasonMissing = computed(() => {
    const v = this.formValue();
    return this.form.touched && v.kind === 'adjustment' && !v.reason.trim();
  });

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.formValue.set(this.form.getRawValue()));
  }

  ngOnInit(): void {
    this.list.load();
    void this.refs.activeWarehouses().then((w) => this.warehouses.set(w));
  }

  openAdjust(): void {
    this.operationId = newOperationId();
    this.form.reset({ kind: 'opening_stock', direction: 'out', quantity: 1 });
    this.picker()?.reset();
    this.locations.set([]);
    this.current.set(null);
    this.formError.set(null);
    this.adjustOpen.set(true);
  }

  pickVariant(v: Variant): void {
    this.form.controls.productVariantId.setValue(v.id);
    void this.loadCurrent();
  }

  async loadLocations(): Promise<void> {
    this.form.controls.storageLocationId.setValue('');
    this.current.set(null);
    const id = this.form.controls.warehouseId.value;
    this.locations.set(id ? await this.refs.locations(id) : []);
  }

  async loadCurrent(): Promise<void> {
    const { productVariantId, storageLocationId } = this.form.getRawValue();
    if (!productVariantId || !storageLocationId) return this.current.set(null);
    const page = await firstValueFrom(
      this.api.get<Page<Balance>>('/inventory/balances', {
        productVariantId,
        storageLocationId,
        includeZero: true,
      }),
    );
    this.current.set(page.items[0]?.onHand ?? 0);
  }

  async submitAdjust(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.reasonMissing()) return;
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    try {
      const result = await firstValueFrom(
        this.api.post<Adjustment>('/inventory/adjustments', {
          operationId: this.operationId,
          kind: v.kind,
          productVariantId: v.productVariantId,
          storageLocationId: v.storageLocationId,
          quantity: this.signedQuantity(),
          reason: v.reason.trim() || undefined,
        }),
      );
      const after = result.movements[0]?.balanceAfter;
      this.toast.success(
        result.replayed
          ? 'This adjustment was already posted'
          : `Stock adjusted — new on-hand quantity: ${after}`,
      );
      this.adjustOpen.set(false);
      this.list.load();
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }

  async reconcile(): Promise<void> {
    this.reconciling.set(true);
    try {
      this.reconciliation.set(
        await firstValueFrom(this.api.get<Reconciliation>('/inventory/reconciliation')),
      );
    } catch (e) {
      this.toast.error(ApiError.from(e).message);
    } finally {
      this.reconciling.set(false);
    }
  }
}
