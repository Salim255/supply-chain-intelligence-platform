import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal, viewChild } from '@angular/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import {
  LocationOption,
  PurchaseOrder,
  PurchaseOrderLine,
  ReceiptResult,
  Variant,
} from '../../core/api/models';
import { Permission } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { BreadcrumbService } from '../../core/ui/breadcrumb.service';
import { ConfirmService } from '../../core/ui/confirm.service';
import { ToastService } from '../../core/ui/toast.service';
import {
  ColumnDirective,
  DataTableComponent,
  ErrorStateComponent,
  LoadingComponent,
} from '../../shared/components/data-table';
import {
  FieldErrorComponent,
  FormErrorComponent,
  integerValidator,
  moneyValidator,
} from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { SkuPickerComponent } from '../../shared/components/sku-picker';
import { PackageCheck, Pencil, Plus, Trash2 } from '../../shared/icons';
import { MoneyPipe, QuantityPipe } from '../../shared/pipes';
import { newOperationId, ReferenceDataService } from '../../shared/reference-data';

type ReceiveRow = FormGroup<{
  lineId: FormControl<string>;
  quantity: FormControl<number>;
  storageLocationId: FormControl<string>;
}>;

@Component({
  selector: 'app-purchase-order-detail',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    LucideAngularModule,
    PageHeaderComponent,
    StatusBadgeComponent,
    DataTableComponent,
    ColumnDirective,
    ModalComponent,
    FieldErrorComponent,
    FormErrorComponent,
    LoadingComponent,
    ErrorStateComponent,
    SkuPickerComponent,
    MoneyPipe,
    QuantityPipe,
  ],
  template: `
    @if (error()) {
      <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
    } @else if (!order()) {
      <div class="card"><app-loading /></div>
    } @else {
      @let po = order()!;
      <div class="page">
        <app-page-header [title]="'Purchase order ' + po.number" [subtitle]="po.supplier.name">
          <app-status-badge [status]="po.status" />
          @if (canWrite && po.status === 'draft') {
            <button
              class="btn btn-primary"
              type="button"
              [disabled]="!po.lines.length || busy()"
              (click)="confirmOrder()"
            >
              Confirm order
            </button>
          }
          @if (canReceive && (po.status === 'confirmed' || po.status === 'partially_received')) {
            <button class="btn btn-primary" type="button" (click)="openReceive()">
              <lucide-icon [img]="PackageCheck" [size]="16" /> Receive goods
            </button>
          }
          @if (
            canWrite &&
            (po.status === 'draft' || po.status === 'confirmed') &&
            po.unitsReceived === 0
          ) {
            <button
              class="btn btn-secondary"
              type="button"
              [disabled]="busy()"
              (click)="cancelOrder()"
            >
              Cancel order
            </button>
          }
        </app-page-header>

        <section class="card">
          <div class="card-body">
            <dl class="details">
              <div>
                <dt>Supplier</dt>
                <dd>
                  <a [routerLink]="['/suppliers', po.supplier.id]"
                    >{{ po.supplier.code }} · {{ po.supplier.name }}</a
                  >
                </dd>
              </div>
              <div>
                <dt>Deliver to</dt>
                <dd>
                  <a [routerLink]="['/warehouses', po.warehouse.id]"
                    >{{ po.warehouse.code }} · {{ po.warehouse.name }}</a
                  >
                </dd>
              </div>
              <div>
                <dt>Order date</dt>
                <dd>{{ po.orderDate | date: 'mediumDate' }}</dd>
              </div>
              <div>
                <dt>Expected</dt>
                <dd>{{ po.expectedDate ? (po.expectedDate | date: 'mediumDate') : '—' }}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>
                  <strong>{{ po.totalAmount | money: po.currency }}</strong>
                </dd>
              </div>
              <div>
                <dt>Received</dt>
                <dd>
                  {{ po.unitsReceived | qty }} of {{ po.unitsOrdered | qty }} units
                  <div
                    class="progress"
                    role="progressbar"
                    aria-label="Received units"
                    [attr.aria-valuenow]="progress()"
                    aria-valuemin="0"
                    aria-valuemax="100"
                  >
                    <span [style.width.%]="progress()"></span>
                  </div>
                </dd>
              </div>
            </dl>
            @if (po.notes) {
              <p class="notes">{{ po.notes }}</p>
            }
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>Order lines</h2>
          </div>
          <app-data-table
            [rows]="po.lines"
            caption="Order lines"
            emptyTitle="No lines yet"
            emptyMessage="Add the SKUs to order below."
          >
            <ng-template appColumn="no" header="#" width="3rem" let-l>{{ l.lineNo }}</ng-template>
            <ng-template appColumn="sku" header="SKU" let-l>
              <span class="mono">{{ l.sku }}</span>
              <div class="subtle">{{ l.productName }} · {{ l.variantName }}</div>
            </ng-template>
            <ng-template appColumn="ordered" header="Ordered" align="right" let-l
              >{{ l.quantityOrdered | qty }} {{ l.unitOfMeasure }}</ng-template
            >
            <ng-template appColumn="received" header="Received" align="right" let-l>{{
              l.quantityReceived | qty
            }}</ng-template>
            <ng-template appColumn="remaining" header="Remaining" align="right" let-l>
              <span [class.subtle]="l.quantityRemaining === 0">{{
                l.quantityRemaining | qty
              }}</span>
            </ng-template>
            <ng-template appColumn="price" header="Unit price" align="right" let-l>{{
              l.unitPrice | money: po.currency : 2
            }}</ng-template>
            <ng-template appColumn="total" header="Line total" align="right" let-l>{{
              l.lineTotal | money: po.currency
            }}</ng-template>
            <ng-template appColumn="actions" header="" align="right" let-l>
              @if (canWrite && po.status === 'draft') {
                <div class="row-actions">
                  <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    [attr.aria-label]="'Edit line ' + l.lineNo"
                    (click)="openEditLine(l)"
                  >
                    <lucide-icon [img]="Pencil" [size]="14" />
                  </button>
                  <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    [attr.aria-label]="'Remove line ' + l.lineNo"
                    (click)="removeLine(l)"
                  >
                    <lucide-icon [img]="Trash2" [size]="14" />
                  </button>
                </div>
              }
            </ng-template>
          </app-data-table>
          <div class="totals">
            <span>Order total</span>
            <strong>{{ po.totalAmount | money: po.currency }}</strong>
          </div>

          @if (canWrite && po.status === 'draft') {
            <form class="add-line" [formGroup]="lineForm" (ngSubmit)="addLine()">
              <app-form-error [error]="lineError()" />
              <div class="add-line-grid">
                <div class="field">
                  <label for="line-sku" class="required">SKU</label>
                  <app-sku-picker
                    inputId="line-sku"
                    [supplierId]="po.supplier.id"
                    (selected)="pickVariant($event)"
                  />
                </div>
                <div class="field">
                  <label for="line-qty" class="required">Quantity</label>
                  <input
                    id="line-qty"
                    class="input input-number"
                    type="number"
                    min="1"
                    formControlName="quantity"
                  />
                  <app-field-error [control]="lineForm.controls.quantity" label="Quantity" />
                </div>
                <div class="field">
                  <label for="line-price">Unit price ({{ po.currency }})</label>
                  <input
                    id="line-price"
                    class="input input-number"
                    inputmode="decimal"
                    formControlName="unitPrice"
                    placeholder="Catalog price"
                  />
                  <app-field-error [control]="lineForm.controls.unitPrice" label="Unit price" />
                </div>
                <button
                  class="btn btn-secondary"
                  type="submit"
                  [disabled]="busy() || !lineForm.controls.productVariantId.value"
                >
                  <lucide-icon [img]="Plus" [size]="14" /> Add line
                </button>
              </div>
              <p class="field-hint">
                Leave the unit price empty to use the supplier's catalog price for the SKU.
              </p>
            </form>
          }
        </section>

        <section class="card">
          <div class="card-header"><h2>Goods receipts</h2></div>
          <app-data-table
            [rows]="po.receipts"
            caption="Goods receipts"
            emptyTitle="Nothing received yet"
          >
            <ng-template appColumn="number" header="Receipt" let-r>
              <a class="mono" routerLink="/purchasing/receipts" [queryParams]="{ open: r.id }">{{
                r.number
              }}</a>
            </ng-template>
            <ng-template appColumn="date" header="Received" let-r>{{
              r.receivedAt | date: 'medium'
            }}</ng-template>
            <ng-template appColumn="units" header="Units" align="right" let-r>{{
              r.units | qty
            }}</ng-template>
            <ng-template appColumn="value" header="Value" align="right" let-r>{{
              r.totalAmount | money: po.currency
            }}</ng-template>
            <ng-template appColumn="by" header="By" let-r
              ><span class="subtle">{{ r.receivedBy ?? '—' }}</span></ng-template
            >
          </app-data-table>
        </section>
      </div>
    }

    @if (editLine(); as l) {
      <app-modal [title]="'Edit line ' + l.lineNo + ' · ' + l.sku" (closed)="editLine.set(null)">
        <form [formGroup]="editForm" (ngSubmit)="saveLine()">
          <app-form-error [error]="lineError()" />
          <div class="form-grid">
            <div class="field">
              <label for="edit-qty" class="required">Quantity</label>
              <input
                id="edit-qty"
                class="input input-number"
                type="number"
                min="1"
                formControlName="quantity"
              />
              <app-field-error [control]="editForm.controls.quantity" label="Quantity" />
            </div>
            <div class="field">
              <label for="edit-price" class="required">Unit price</label>
              <input
                id="edit-price"
                class="input input-number"
                inputmode="decimal"
                formControlName="unitPrice"
              />
              <app-field-error [control]="editForm.controls.unitPrice" label="Unit price" />
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="editLine.set(null)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="busy()">Save line</button>
          </div>
        </form>
      </app-modal>
    }

    @if (receiveOpen()) {
      <app-modal
        [title]="'Receive goods · ' + order()!.number"
        width="820px"
        (closed)="receiveOpen.set(false)"
      >
        <form [formGroup]="receiveForm" (ngSubmit)="submitReceipt()">
          <app-form-error [error]="receiveError()" />
          <p class="subtle">
            Enter the quantities that physically arrived and where they were put away in
            {{ order()!.warehouse.code }}. Lines left at 0 are not received.
          </p>
          <table class="table receive-table">
            <caption class="sr-only">
              Lines to receive
            </caption>
            <thead>
              <tr>
                <th scope="col">SKU</th>
                <th scope="col" class="num">Remaining</th>
                <th scope="col" class="num">Receive now</th>
                <th scope="col">Put away to</th>
              </tr>
            </thead>
            <tbody formArrayName="rows">
              @for (row of rows.controls; track row.controls.lineId.value; let i = $index) {
                @let line = lineById(row.controls.lineId.value);
                <tr [formGroupName]="i">
                  <td>
                    <span class="mono">{{ line.sku }}</span>
                    <div class="subtle">{{ line.variantName }}</div>
                  </td>
                  <td class="num">{{ line.quantityRemaining | qty }}</td>
                  <td class="num">
                    <label class="sr-only" [for]="'rcv-qty-' + i"
                      >Quantity to receive for {{ line.sku }}</label
                    >
                    <input
                      [id]="'rcv-qty-' + i"
                      class="input input-number qty-input"
                      type="number"
                      min="0"
                      [max]="line.quantityRemaining"
                      formControlName="quantity"
                    />
                    @if (row.controls.quantity.value > line.quantityRemaining) {
                      <div class="field-error">Max {{ line.quantityRemaining }}</div>
                    }
                  </td>
                  <td>
                    <label class="sr-only" [for]="'rcv-loc-' + i"
                      >Location for {{ line.sku }}</label
                    >
                    <select
                      [id]="'rcv-loc-' + i"
                      class="select"
                      formControlName="storageLocationId"
                    >
                      @for (loc of locations(); track loc.id) {
                        <option [value]="loc.id">{{ loc.path }}</option>
                      }
                    </select>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          @if (!locations().length) {
            <div class="alert alert-warning" role="alert">
              Warehouse {{ order()!.warehouse.code }} has no active storage locations. Add one
              before receiving.
            </div>
          }
          <div class="field">
            <label for="rcv-notes">Notes</label>
            <input
              id="rcv-notes"
              class="input"
              formControlName="notes"
              placeholder="Delivery note number, condition, …"
            />
          </div>
          <div class="form-actions">
            <span class="subtle receive-summary"
              >{{ receiveUnits() | qty }} units in this receipt</span
            >
            <button type="button" class="btn btn-secondary" (click)="receiveOpen.set(false)">
              Cancel
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              [disabled]="busy() || receiveUnits() === 0 || !locations().length"
            >
              Post receipt
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
  styles: `
    .notes {
      margin-top: var(--space-4);
      white-space: pre-wrap;
      color: var(--color-text-muted);
    }
    .progress {
      margin-top: var(--space-2);
      max-width: 220px;
    }
    .totals {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-4);
      padding: var(--space-3) var(--space-5);
      border-top: var(--border-width) solid var(--color-border);
      font-size: var(--text-lg);
    }
    .add-line {
      padding: var(--space-4) var(--space-5);
      border-top: var(--border-width) solid var(--color-border);
      background: var(--color-surface-sunken);
    }
    .add-line-grid {
      display: grid;
      grid-template-columns: minmax(240px, 2fr) 120px 160px auto;
      gap: var(--space-3);
      align-items: end;
    }
    @media (max-width: 800px) {
      .add-line-grid {
        grid-template-columns: 1fr;
      }
    }
    .row-actions {
      display: inline-flex;
      gap: var(--space-1);
    }
    .receive-table {
      margin: var(--space-3) 0;
    }
    .qty-input {
      width: 110px;
      margin-left: auto;
    }
    .receive-summary {
      margin-right: auto;
    }
  `,
})
export class PurchaseOrderDetailComponent implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly refs = inject(ReferenceDataService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  readonly canWrite = this.auth.hasPermission(Permission.PurchasingWrite);
  readonly canReceive = this.auth.hasPermission(Permission.PurchasingReceive);
  readonly PackageCheck = PackageCheck;
  readonly Pencil = Pencil;
  readonly Plus = Plus;
  readonly Trash2 = Trash2;

  readonly order = signal<PurchaseOrder | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly lineError = signal<ApiError | null>(null);
  readonly receiveError = signal<ApiError | null>(null);
  readonly editLine = signal<PurchaseOrderLine | null>(null);
  readonly receiveOpen = signal(false);
  readonly locations = signal<LocationOption[]>([]);
  readonly receiveUnits = signal(0);
  private readonly picker = viewChild(SkuPickerComponent);
  private receiptOperationId = newOperationId();

  readonly progress = computed(() => {
    const po = this.order();
    return po && po.unitsOrdered ? Math.round((po.unitsReceived / po.unitsOrdered) * 100) : 0;
  });

  readonly lineForm = this.fb.group({
    productVariantId: ['', Validators.required],
    quantity: [1, [Validators.required, Validators.min(1), integerValidator]],
    unitPrice: ['', moneyValidator],
  });
  readonly editForm = this.fb.group({
    quantity: [1, [Validators.required, Validators.min(1), integerValidator]],
    unitPrice: ['', [Validators.required, moneyValidator]],
  });
  readonly receiveForm = this.fb.group({
    rows: this.fb.array<ReceiveRow>([]),
    notes: [''],
  });

  get rows(): FormArray<ReceiveRow> {
    return this.receiveForm.controls.rows;
  }

  constructor() {
    this.receiveForm.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() =>
        this.receiveUnits.set(
          this.rows.controls.reduce((n, r) => n + (Number(r.controls.quantity.value) || 0), 0),
        ),
      );
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.setOrder(
        await firstValueFrom(this.api.get<PurchaseOrder>(`/purchase-orders/${this.id()}`)),
      );
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }

  private setOrder(po: PurchaseOrder): void {
    this.order.set(po);
    this.breadcrumbs.setCurrentLabel(po.number);
  }

  lineById(id: string): PurchaseOrderLine {
    return this.order()!.lines.find((l) => l.id === id)!;
  }

  private async run(
    call: () => Promise<PurchaseOrder>,
    success: string,
    onError: (e: ApiError) => void,
  ): Promise<boolean> {
    this.busy.set(true);
    try {
      this.setOrder(await call());
      this.toast.success(success);
      return true;
    } catch (e) {
      onError(ApiError.from(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  pickVariant(v: Variant): void {
    this.lineForm.controls.productVariantId.setValue(v.id);
  }

  async addLine(): Promise<void> {
    if (this.lineForm.invalid) return this.lineForm.markAllAsTouched();
    const v = this.lineForm.getRawValue();
    this.lineError.set(null);
    const ok = await this.run(
      () =>
        firstValueFrom(
          this.api.post<PurchaseOrder>(`/purchase-orders/${this.id()}/lines`, {
            productVariantId: v.productVariantId,
            quantity: Number(v.quantity),
            unitPrice: String(v.unitPrice).trim() || undefined,
          }),
        ),
      'Line added',
      (e) => this.lineError.set(e),
    );
    if (ok) {
      this.lineForm.reset({ quantity: 1, unitPrice: '' });
      this.picker()?.reset();
    }
  }

  openEditLine(l: PurchaseOrderLine): void {
    this.editForm.reset({ quantity: l.quantityOrdered, unitPrice: l.unitPrice });
    this.lineError.set(null);
    this.editLine.set(l);
  }

  async saveLine(): Promise<void> {
    if (this.editForm.invalid) return this.editForm.markAllAsTouched();
    const v = this.editForm.getRawValue();
    const ok = await this.run(
      () =>
        firstValueFrom(
          this.api.patch<PurchaseOrder>(
            `/purchase-orders/${this.id()}/lines/${this.editLine()!.id}`,
            {
              quantity: Number(v.quantity),
              unitPrice: String(v.unitPrice).trim(),
            },
          ),
        ),
      'Line updated',
      (e) => this.lineError.set(e),
    );
    if (ok) this.editLine.set(null);
  }

  async removeLine(l: PurchaseOrderLine): Promise<void> {
    if (
      !(await this.confirm.confirm({
        title: `Remove line ${l.lineNo}?`,
        message: `${l.sku} will be removed from the order.`,
        confirmLabel: 'Remove',
        danger: true,
      }))
    )
      return;
    await this.run(
      () =>
        firstValueFrom(
          this.api.delete<PurchaseOrder>(`/purchase-orders/${this.id()}/lines/${l.id}`),
        ),
      'Line removed',
      (e) => this.toast.error(e.message),
    );
  }

  async confirmOrder(): Promise<void> {
    const po = this.order()!;
    if (
      !(await this.confirm.confirm({
        title: `Confirm ${po.number}?`,
        message: 'Confirmed orders can be received but their lines can no longer be changed.',
        confirmLabel: 'Confirm order',
      }))
    )
      return;
    await this.run(
      () =>
        firstValueFrom(this.api.post<PurchaseOrder>(`/purchase-orders/${this.id()}/confirm`, {})),
      `${po.number} confirmed`,
      (e) => this.toast.error(e.message),
    );
  }

  async cancelOrder(): Promise<void> {
    const po = this.order()!;
    if (
      !(await this.confirm.confirm({
        title: `Cancel ${po.number}?`,
        message: 'The order will be closed. This cannot be undone.',
        confirmLabel: 'Cancel order',
        cancelLabel: 'Keep order',
        danger: true,
      }))
    )
      return;
    await this.run(
      () =>
        firstValueFrom(this.api.post<PurchaseOrder>(`/purchase-orders/${this.id()}/cancel`, {})),
      `${po.number} cancelled`,
      (e) => this.toast.error(e.message),
    );
  }

  async openReceive(): Promise<void> {
    const po = this.order()!;
    this.receiptOperationId = newOperationId();
    this.receiveError.set(null);
    const locations = await this.refs.locations(po.warehouse.id);
    this.locations.set(locations);
    this.rows.clear();
    for (const l of po.lines.filter((x) => x.quantityRemaining > 0)) {
      this.rows.push(
        this.fb.group({
          lineId: [l.id],
          quantity: [
            l.quantityRemaining,
            [Validators.min(0), Validators.max(l.quantityRemaining), integerValidator],
          ],
          storageLocationId: [locations[0]?.id ?? ''],
        }),
      );
    }
    this.receiveForm.controls.notes.setValue('');
    this.receiveOpen.set(true);
  }

  async submitReceipt(): Promise<void> {
    if (this.receiveForm.invalid) return this.receiveForm.markAllAsTouched();
    const lines = this.rows.controls
      .map((r) => r.getRawValue())
      .filter((r) => Number(r.quantity) > 0)
      .map((r) => ({
        purchaseOrderLineId: r.lineId,
        quantity: Number(r.quantity),
        storageLocationId: r.storageLocationId,
      }));
    if (!lines.length) return;
    this.busy.set(true);
    this.receiveError.set(null);
    try {
      const result = await firstValueFrom(
        this.api.post<ReceiptResult>(`/purchase-orders/${this.id()}/receipts`, {
          operationId: this.receiptOperationId,
          notes: this.receiveForm.controls.notes.value.trim() || undefined,
          lines,
        }),
      );
      this.setOrder(result.purchaseOrder);
      this.toast.success(
        result.replayed
          ? `${result.receipt.number} was already posted`
          : `${result.receipt.number} posted — order is now ${result.purchaseOrder.status.replace('_', ' ')}`,
      );
      this.receiveOpen.set(false);
    } catch (e) {
      this.receiveError.set(ApiError.from(e));
    } finally {
      this.busy.set(false);
    }
  }
}
