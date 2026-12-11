import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { Customer, CustomerListItem } from '../../core/api/models';
import { Permission } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';
import {
  ColumnDirective,
  DataTableComponent,
  PaginationComponent,
} from '../../shared/components/data-table';
import { FormErrorComponent } from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { Plus } from '../../shared/icons';
import { ListState } from '../../shared/list-state';
import { JoinPipe } from '../../shared/pipes';
import { CustomerFormComponent, customerForm, customerPayload } from './customer-form';

@Component({
  selector: 'app-customers-list',
  imports: [
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeaderComponent,
    StatusBadgeComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    ModalComponent,
    FormErrorComponent,
    CustomerFormComponent,
    JoinPipe,
  ],
  template: `
    <div class="page">
      <app-page-header title="Customers" subtitle="Companies the organization sells to">
        @if (canWrite) {
          <button class="btn btn-primary" type="button" (click)="openCreate()">
            <lucide-icon [img]="Plus" [size]="16" /> New customer
          </button>
        }
      </app-page-header>
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search code, name or email…"
            aria-label="Search customers"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by status"
            (change)="list.setFilter('status', $any($event.target).value || undefined)"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="on_hold">On hold</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          [clickable]="true"
          (rowActivated)="open($event)"
          (retry)="list.load()"
          caption="Customers"
          emptyTitle="No customers found"
          emptyMessage="Add a customer to start recording sales orders."
        >
          <ng-template appColumn="code" header="Code" let-c
            ><span class="mono">{{ c.code }}</span></ng-template
          >
          <ng-template appColumn="name" header="Name" let-c
            ><strong>{{ c.name }}</strong></ng-template
          >
          <ng-template appColumn="email" header="Email" let-c>{{ c.email ?? '—' }}</ng-template>
          <ng-template appColumn="location" header="Location" let-c>{{
            [c.city, c.countryCode] | join: ', '
          }}</ng-template>
          <ng-template appColumn="currency" header="Currency" let-c>{{ c.currency }}</ng-template>
          <ng-template appColumn="drafts" header="Draft orders" align="right" let-c>{{
            c.draftOrders
          }}</ng-template>
          <ng-template appColumn="status" header="Status" let-c
            ><app-status-badge [status]="c.status"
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
      <app-modal title="New customer" width="680px" (closed)="createOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <app-customer-form [form]="form" />
          <p class="field-hint">Use synthetic contact details in development environments.</p>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="createOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Create customer
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
})
export class CustomersListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly canWrite = inject(AuthService).hasPermission(Permission.CustomersWrite);
  readonly Plus = Plus;
  readonly list = new ListState<CustomerListItem, { status?: string }>(
    (q) => this.api.get<Page<CustomerListItem>>('/customers', q),
    {},
  );
  readonly form = customerForm(inject(NonNullableFormBuilder));
  readonly createOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);

  ngOnInit(): void {
    this.list.load();
  }

  open(c: CustomerListItem): void {
    void this.router.navigate(['/customers', c.id]);
  }

  openCreate(): void {
    this.form.reset({ currency: 'EUR', paymentTermsDays: 30 });
    this.formError.set(null);
    this.createOpen.set(true);
  }

  async create(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    this.saving.set(true);
    this.formError.set(null);
    try {
      const c = await firstValueFrom(
        this.api.post<Customer>('/customers', customerPayload(this.form)),
      );
      this.toast.success(`Customer ${c.code} created`);
      this.createOpen.set(false);
      await this.router.navigate(['/customers', c.id]);
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }
}
