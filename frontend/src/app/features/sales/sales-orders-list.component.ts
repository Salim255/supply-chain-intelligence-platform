import { DatePipe } from '@angular/common';
import { Component, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { CustomerListItem, SalesOrder, SalesOrderListItem } from '../../core/api/models';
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
  selector: 'app-sales-orders-list',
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
        title="Sales orders"
        subtitle="Draft customer orders. Drafts do not reserve or reduce stock."
      >
        @if (canWrite) {
          <button class="btn btn-primary" type="button" (click)="openCreate()">
            <lucide-icon [img]="Plus" [size]="16" /> New sales order
          </button>
        }
      </app-page-header>
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search SO number, customer or reference…"
            aria-label="Search sales orders"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by status"
            (change)="list.setFilter('status', $any($event.target).value || undefined)"
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="cancelled">Cancelled</option>
          </select>
          @if (customerId()) {
            <button class="btn btn-ghost btn-sm" type="button" (click)="clearCustomer()">
              Showing one customer · show all
            </button>
          }
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          [clickable]="true"
          (rowActivated)="open($event)"
          (retry)="list.load()"
          caption="Sales orders"
          emptyTitle="No sales orders"
          emptyMessage="Create a draft sales order for a customer."
        >
          <ng-template appColumn="number" header="Number" let-so
            ><strong class="mono">{{ so.number }}</strong></ng-template
          >
          <ng-template appColumn="customer" header="Customer" let-so>{{
            so.customer.name
          }}</ng-template>
          <ng-template appColumn="reference" header="Customer ref." let-so>{{
            so.customerReference ?? '—'
          }}</ng-template>
          <ng-template appColumn="date" header="Ordered" let-so>{{
            so.orderDate | date: 'mediumDate'
          }}</ng-template>
          <ng-template appColumn="requested" header="Requested" let-so>{{
            so.requestedDate ? (so.requestedDate | date: 'mediumDate') : '—'
          }}</ng-template>
          <ng-template appColumn="units" header="Units" align="right" let-so>{{
            so.units | qty
          }}</ng-template>
          <ng-template appColumn="total" header="Total" align="right" let-so>{{
            so.totalAmount | money: so.currency
          }}</ng-template>
          <ng-template appColumn="status" header="Status" let-so
            ><app-status-badge [status]="so.status"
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
      <app-modal title="New sales order" (closed)="createOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="so-customer" class="required">Customer</label>
              <select id="so-customer" class="select" formControlName="customerId">
                <option value="">Select…</option>
                @for (c of customers(); track c.id) {
                  <option [value]="c.id">{{ c.code }} · {{ c.name }} ({{ c.currency }})</option>
                }
              </select>
              <app-field-error [control]="form.controls.customerId" label="Customer" />
            </div>
            <div class="field">
              <label for="so-requested">Requested delivery</label>
              <input id="so-requested" class="input" type="date" formControlName="requestedDate" />
            </div>
            <div class="field">
              <label for="so-ref">Customer reference</label>
              <input id="so-ref" class="input" formControlName="customerReference" />
            </div>
            <div class="field span-all">
              <label for="so-notes">Notes</label>
              <textarea id="so-notes" class="textarea" formControlName="notes"></textarea>
            </div>
          </div>
          <p class="field-hint">
            The order uses the customer's currency and default shipping address.
          </p>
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
export class SalesOrdersListComponent implements OnInit {
  /** Query params: filter by customer, or open the create dialog pre-filled for a customer. */
  readonly customerId = input<string | undefined>(undefined);
  readonly newFor = input<string | undefined>(undefined);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly refs = inject(ReferenceDataService);
  readonly canWrite = inject(AuthService).hasPermission(Permission.SalesWrite);
  readonly Plus = Plus;
  readonly list = new ListState<SalesOrderListItem, { status?: string; customerId?: string }>(
    (q) => this.api.get<Page<SalesOrderListItem>>('/sales-orders', q),
    {},
  );
  readonly customers = signal<CustomerListItem[]>([]);
  readonly createOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({
    customerId: ['', Validators.required],
    requestedDate: [''],
    customerReference: ['', Validators.maxLength(100)],
    notes: [''],
  });

  ngOnInit(): void {
    if (this.customerId()) this.list.setFilter('customerId', this.customerId());
    else this.list.load();
    const newFor = this.newFor();
    if (newFor && this.canWrite) void this.openCreate(newFor);
  }

  clearCustomer(): void {
    void this.router.navigate([], { queryParams: {} });
    this.list.setFilter('customerId', undefined);
  }

  open(so: SalesOrderListItem): void {
    void this.router.navigate(['/sales/orders', so.id]);
  }

  async openCreate(customerId = ''): Promise<void> {
    this.form.reset({ customerId });
    this.formError.set(null);
    this.createOpen.set(true);
    this.customers.set(await this.refs.activeCustomers());
  }

  async create(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    try {
      const so = await firstValueFrom(
        this.api.post<SalesOrder>('/sales-orders', {
          customerId: v.customerId,
          requestedDate: v.requestedDate || undefined,
          customerReference: v.customerReference.trim() || undefined,
          notes: v.notes.trim() || undefined,
        }),
      );
      this.toast.success(`${so.number} created as draft`);
      this.createOpen.set(false);
      await this.router.navigate(['/sales/orders', so.id]);
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }
}
