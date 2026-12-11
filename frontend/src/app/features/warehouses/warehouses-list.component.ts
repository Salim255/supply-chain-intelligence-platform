import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { WarehouseDetail, WarehouseListItem } from '../../core/api/models';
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
import { JoinPipe, QuantityPipe } from '../../shared/pipes';
import { WarehouseFormComponent, warehouseForm, warehousePayload } from './warehouse-form';

@Component({
  selector: 'app-warehouses-list',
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
    WarehouseFormComponent,
    QuantityPipe,
  ],
  template: `
    <div class="page">
      <app-page-header title="Warehouses" subtitle="Physical sites and their storage locations">
        @if (canWrite) {
          <button class="btn btn-primary" type="button" (click)="openCreate()">
            <lucide-icon [img]="Plus" [size]="16" /> New warehouse
          </button>
        }
      </app-page-header>
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search code, name or city…"
            aria-label="Search warehouses"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by status"
            (change)="list.setFilter('status', $any($event.target).value || undefined)"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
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
          caption="Warehouses"
          emptyTitle="No warehouses found"
          emptyMessage="Create a warehouse to start tracking stock by location."
        >
          <ng-template appColumn="code" header="Code" let-w
            ><span class="mono">{{ w.code }}</span></ng-template
          >
          <ng-template appColumn="name" header="Name" let-w
            ><strong>{{ w.name }}</strong></ng-template
          >
          <ng-template appColumn="location" header="Location" let-w>{{
            [w.city, w.countryCode] | join: ', '
          }}</ng-template>
          <ng-template appColumn="locations" header="Storage locations" align="right" let-w>{{
            w.locationCount
          }}</ng-template>
          <ng-template appColumn="skus" header="SKUs in stock" align="right" let-w>{{
            w.skuCount ?? 0
          }}</ng-template>
          <ng-template appColumn="units" header="Units on hand" align="right" let-w>{{
            w.onHandUnits ?? 0 | qty
          }}</ng-template>
          <ng-template appColumn="status" header="Status" let-w
            ><app-status-badge [status]="w.status"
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
      <app-modal title="New warehouse" width="620px" (closed)="createOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <app-warehouse-form [form]="form" />
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="createOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Create warehouse
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
})
export class WarehousesListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly canWrite = inject(AuthService).hasPermission(Permission.WarehousesWrite);
  readonly Plus = Plus;
  readonly list = new ListState<WarehouseListItem, { status?: string }>(
    (q) => this.api.get<Page<WarehouseListItem>>('/warehouses', q),
    {},
  );
  readonly form = warehouseForm(inject(NonNullableFormBuilder));
  readonly createOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);

  ngOnInit(): void {
    this.list.load();
  }

  open(w: WarehouseListItem): void {
    void this.router.navigate(['/warehouses', w.id]);
  }

  openCreate(): void {
    this.form.reset();
    this.form.controls.code.enable();
    this.formError.set(null);
    this.createOpen.set(true);
  }

  async create(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    this.saving.set(true);
    this.formError.set(null);
    try {
      const w = await firstValueFrom(
        this.api.post<WarehouseDetail>('/warehouses', warehousePayload(this.form)),
      );
      this.toast.success(`Warehouse ${w.code} created`);
      this.createOpen.set(false);
      await this.router.navigate(['/warehouses', w.id]);
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }
}
