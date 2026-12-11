import { DatePipe } from '@angular/common';
import { Component, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { SalesOrder, Variant } from '../../core/api/models';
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
import { Info, Pencil, Plus, Trash2 } from '../../shared/icons';
import { MoneyPipe, QuantityPipe } from '../../shared/pipes';

type SalesLine = SalesOrder['lines'][number];

const AVAILABILITY: Record<SalesLine['availability'], { label: string; css: string }> = {
  available: { label: 'In stock', css: 'badge-success' },
  partial: { label: 'Partly in stock', css: 'badge-warning' },
  unavailable: { label: 'Out of stock', css: 'badge-danger' },
};

@Component({
  selector: 'app-sales-order-detail',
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
      @let so = order()!;
      @let editable = canWrite && so.status === 'draft';
      <div class="page">
        <app-page-header [title]="'Sales order ' + so.number" [subtitle]="so.customer.name">
          <app-status-badge [status]="so.status" />
          @if (editable) {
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

        @if (so.status === 'draft') {
          <div class="alert alert-info" role="note">
            <lucide-icon [img]="Info" [size]="16" />
            <span>
              Draft orders do not reserve or reduce stock. The availability column shows current
              stock on hand across all warehouses, for information only.
            </span>
          </div>
        }

        <section class="card">
          <div class="card-body">
            <dl class="details">
              <div>
                <dt>Customer</dt>
                <dd>
                  <a [routerLink]="['/customers', so.customer.id]"
                    >{{ so.customer.code }} · {{ so.customer.name }}</a
                  >
                </dd>
              </div>
              <div>
                <dt>Ship to</dt>
                <dd>
                  @if (so.shippingAddress; as a) {
                    {{ a.label ? a.label + ' · ' : '' }}{{ a.line1 }}, {{ a.city }}
                    {{ a.countryCode }}
                  } @else {
                    <span class="subtle">No shipping address</span>
                  }
                </dd>
              </div>
              <div>
                <dt>Order date</dt>
                <dd>{{ so.orderDate | date: 'mediumDate' }}</dd>
              </div>
              <div>
                <dt>Requested</dt>
                <dd>{{ so.requestedDate ? (so.requestedDate | date: 'mediumDate') : '—' }}</dd>
              </div>
              <div>
                <dt>Customer reference</dt>
                <dd>{{ so.customerReference ?? '—' }}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>
                  <strong>{{ so.totalAmount | money: so.currency }}</strong>
                </dd>
              </div>
            </dl>
            @if (so.notes) {
              <p class="notes">{{ so.notes }}</p>
            }
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h2>Order lines</h2></div>
          <app-data-table
            [rows]="so.lines"
            caption="Order lines"
            emptyTitle="No lines yet"
            emptyMessage="Add the SKUs the customer wants below."
          >
            <ng-template appColumn="no" header="#" width="3rem" let-l>{{ l.lineNo }}</ng-template>
            <ng-template appColumn="sku" header="SKU" let-l>
              <span class="mono">{{ l.sku }}</span>
              <div class="subtle">{{ l.productName }} · {{ l.variantName }}</div>
            </ng-template>
            <ng-template appColumn="qty" header="Quantity" align="right" let-l
              >{{ l.quantity | qty }} {{ l.unitOfMeasure }}</ng-template
            >
            <ng-template appColumn="availability" header="Available now" let-l>
              @if (so.status === 'draft') {
                <span class="badge" [class]="'badge ' + availability(l).css">{{
                  availability(l).label
                }}</span>
                <span class="subtle"> {{ l.availableNow | qty }}</span>
              } @else {
                <span class="subtle">—</span>
              }
            </ng-template>
            <ng-template appColumn="price" header="Unit price" align="right" let-l>{{
              l.unitPrice | money: so.currency : 2
            }}</ng-template>
            <ng-template appColumn="total" header="Line total" align="right" let-l>{{
              l.lineTotal | money: so.currency
            }}</ng-template>
            <ng-template appColumn="actions" header="" align="right" let-l>
              @if (editable) {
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
            <strong>{{ so.totalAmount | money: so.currency }}</strong>
          </div>

          @if (editable) {
            <form class="add-line" [formGroup]="lineForm" (ngSubmit)="addLine()">
              <app-form-error [error]="lineError()" />
              <div class="add-line-grid">
                <div class="field">
                  <label for="line-sku" class="required">SKU</label>
                  <app-sku-picker inputId="line-sku" (selected)="pickVariant($event)" />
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
                  <label for="line-price" class="required">Unit price ({{ so.currency }})</label>
                  <input
                    id="line-price"
                    class="input input-number"
                    inputmode="decimal"
                    formControlName="unitPrice"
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
            </form>
          }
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
  `,
  styles: `
    .alert {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
    }
    .notes {
      margin-top: var(--space-4);
      white-space: pre-wrap;
      color: var(--color-text-muted);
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
  `,
})
export class SalesOrderDetailComponent implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly canWrite = inject(AuthService).hasPermission(Permission.SalesWrite);
  readonly Info = Info;
  readonly Pencil = Pencil;
  readonly Plus = Plus;
  readonly Trash2 = Trash2;
  readonly order = signal<SalesOrder | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly lineError = signal<ApiError | null>(null);
  readonly editLine = signal<SalesLine | null>(null);
  private readonly picker = viewChild(SkuPickerComponent);
  readonly lineForm = this.fb.group({
    productVariantId: ['', Validators.required],
    quantity: [1, [Validators.required, Validators.min(1), integerValidator]],
    unitPrice: ['', [Validators.required, moneyValidator]],
  });
  readonly editForm = this.fb.group({
    quantity: [1, [Validators.required, Validators.min(1), integerValidator]],
    unitPrice: ['', [Validators.required, moneyValidator]],
  });

  ngOnInit(): void {
    void this.load();
  }

  availability(l: SalesLine): { label: string; css: string } {
    return AVAILABILITY[l.availability];
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.setOrder(await firstValueFrom(this.api.get<SalesOrder>(`/sales-orders/${this.id()}`)));
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }

  private setOrder(so: SalesOrder): void {
    this.order.set(so);
    this.breadcrumbs.setCurrentLabel(so.number);
  }

  private async run(
    call: () => Promise<SalesOrder>,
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
          this.api.post<SalesOrder>(`/sales-orders/${this.id()}/lines`, {
            productVariantId: v.productVariantId,
            quantity: Number(v.quantity),
            unitPrice: String(v.unitPrice).trim(),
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

  openEditLine(l: SalesLine): void {
    this.editForm.reset({ quantity: l.quantity, unitPrice: l.unitPrice });
    this.lineError.set(null);
    this.editLine.set(l);
  }

  async saveLine(): Promise<void> {
    if (this.editForm.invalid) return this.editForm.markAllAsTouched();
    const v = this.editForm.getRawValue();
    const ok = await this.run(
      () =>
        firstValueFrom(
          this.api.patch<SalesOrder>(`/sales-orders/${this.id()}/lines/${this.editLine()!.id}`, {
            quantity: Number(v.quantity),
            unitPrice: String(v.unitPrice).trim(),
          }),
        ),
      'Line updated',
      (e) => this.lineError.set(e),
    );
    if (ok) this.editLine.set(null);
  }

  async removeLine(l: SalesLine): Promise<void> {
    const ok = await this.confirm.confirm({
      title: `Remove line ${l.lineNo}?`,
      message: `${l.sku} will be removed from the order.`,
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    await this.run(
      () => firstValueFrom(this.api.delete<SalesOrder>(`/sales-orders/${this.id()}/lines/${l.id}`)),
      'Line removed',
      (e) => this.toast.error(e.message),
    );
  }

  async cancelOrder(): Promise<void> {
    const ok = await this.confirm.confirm({
      title: 'Cancel sales order?',
      message: 'A cancelled order cannot be edited again.',
      confirmLabel: 'Cancel order',
      danger: true,
    });
    if (!ok) return;
    await this.run(
      () => firstValueFrom(this.api.post<SalesOrder>(`/sales-orders/${this.id()}/cancel`, {})),
      'Sales order cancelled',
      (e) => this.toast.error(e.message),
    );
  }
}
