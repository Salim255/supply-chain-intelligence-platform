import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { SupplierDetail, SupplierListItem } from '../../core/api/models';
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
import { JoinPipe } from '../../shared/pipes';
import { ListState } from '../../shared/list-state';
import { SupplierFormComponent, supplierForm, supplierPayload } from './supplier-form';

@Component({
  selector: 'app-suppliers-list',
  imports: [
    JoinPipe,
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeaderComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    StatusBadgeComponent,
    ModalComponent,
    FormErrorComponent,
    SupplierFormComponent,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Suppliers"
        subtitle="Companies the organization purchases products from"
      >
        @if (canWrite) {
          <button class="btn btn-primary" type="button" (click)="openCreate()">
            <lucide-icon [img]="Plus" [size]="16" /> New supplier
          </button>
        }
      </app-page-header>
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search code, name or email…"
            aria-label="Search suppliers"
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
          caption="Suppliers"
          emptyTitle="No suppliers found"
          emptyMessage="Register a supplier to build its product catalog."
        >
          <ng-template appColumn="code" header="Code" let-s
            ><span class="mono">{{ s.code }}</span></ng-template
          >
          <ng-template appColumn="name" header="Name" let-s
            ><strong>{{ s.name }}</strong></ng-template
          >
          <ng-template appColumn="contact" header="Contact" let-s>
            {{ s.primaryContact ?? '—' }}
            @if (s.email) {
              <div class="subtle">{{ s.email }}</div>
            }
          </ng-template>
          <ng-template appColumn="location" header="Location" let-s>{{
            [s.city, s.countryCode] | join: ', '
          }}</ng-template>
          <ng-template appColumn="currency" header="Currency" let-s>{{ s.currency }}</ng-template>
          <ng-template appColumn="products" header="SKUs offered" align="right" let-s>{{
            s.productCount
          }}</ng-template>
          <ng-template appColumn="status" header="Status" let-s
            ><app-status-badge [status]="s.status"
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
      <app-modal title="New supplier" width="680px" (closed)="createOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <app-supplier-form [form]="form" />
          <p class="field-hint">Use synthetic contact details in development environments.</p>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="createOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Create supplier
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
})
export class SuppliersListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly canWrite = inject(AuthService).hasPermission(Permission.SuppliersWrite);
  readonly Plus = Plus;
  readonly list = new ListState<SupplierListItem, { status?: string }>(
    (q) => this.api.get<Page<SupplierListItem>>('/suppliers', q),
    {},
  );
  readonly form = supplierForm(inject(NonNullableFormBuilder));
  readonly createOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);

  ngOnInit(): void {
    this.list.load();
  }

  open(s: SupplierListItem): void {
    void this.router.navigate(['/suppliers', s.id]);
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
      const s = await firstValueFrom(
        this.api.post<SupplierDetail>('/suppliers', supplierPayload(this.form)),
      );
      this.toast.success(`Supplier ${s.code} created`);
      this.createOpen.set(false);
      await this.router.navigate(['/suppliers', s.id]);
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }
}
