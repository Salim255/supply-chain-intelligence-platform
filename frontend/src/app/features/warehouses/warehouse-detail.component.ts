import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { StorageLocation, WarehouseDetail } from '../../core/api/models';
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
import { FieldErrorComponent, FormErrorComponent } from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { Pencil, Plus } from '../../shared/icons';
import { JoinPipe } from '../../shared/pipes';
import { WarehouseFormComponent, warehouseForm, warehousePayload } from './warehouse-form';

export const LOCATION_TYPES = ['zone', 'aisle', 'rack', 'shelf', 'bin', 'area'] as const;

@Component({
  selector: 'app-warehouse-detail',
  imports: [
    JoinPipe,
    ReactiveFormsModule,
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
    WarehouseFormComponent,
  ],
  template: `
    @if (error()) {
      <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
    } @else if (!warehouse()) {
      <div class="card"><app-loading /></div>
    } @else {
      @let w = warehouse()!;
      <div class="page">
        <app-page-header [title]="w.name" [subtitle]="w.code">
          <app-status-badge [status]="w.status" />
          @if (canWrite) {
            <button class="btn btn-secondary" type="button" (click)="openEdit()">
              <lucide-icon [img]="Pencil" [size]="16" /> Edit
            </button>
            @if (w.status === 'active') {
              <button class="btn btn-secondary" type="button" (click)="setStatus('archived')">
                Archive
              </button>
            } @else {
              <button class="btn btn-secondary" type="button" (click)="setStatus('active')">
                Reactivate
              </button>
            }
          }
        </app-page-header>

        <section class="card">
          <div class="card-body">
            <dl class="details">
              <div>
                <dt>Address</dt>
                <dd>{{ w.addressLine1 ?? '—' }}</dd>
              </div>
              <div>
                <dt>City</dt>
                <dd>{{ [w.postalCode, w.city] | join: ' ' }}</dd>
              </div>
              <div>
                <dt>Country</dt>
                <dd>{{ w.countryCode ?? '—' }}</dd>
              </div>
              <div>
                <dt>Active locations</dt>
                <dd>{{ activeCount() }}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <div>
              <h2>Storage locations</h2>
              <p class="subtle">
                Zones, aisles, racks, shelves and bins. A location cannot be moved below itself or
                one of its descendants.
              </p>
            </div>
            @if (canWrite && w.status === 'active') {
              <button class="btn btn-primary btn-sm" type="button" (click)="openLocation(null)">
                <lucide-icon [img]="Plus" [size]="14" /> Add location
              </button>
            }
          </div>
          <app-data-table
            [rows]="w.locations"
            caption="Storage locations"
            emptyTitle="No storage locations"
            emptyMessage="Add a location so stock can be received into this warehouse."
          >
            <ng-template appColumn="code" header="Location" let-l>
              <span class="tree-cell" [style.padding-left.rem]="l.depth * 1.25">
                @if (l.depth > 0) {
                  <span class="tree-branch" aria-hidden="true">└</span>
                }
                <span class="mono">{{ l.code }}</span>
              </span>
            </ng-template>
            <ng-template appColumn="name" header="Name" let-l>{{ l.name }}</ng-template>
            <ng-template appColumn="type" header="Type" let-l
              ><span class="badge">{{ l.locationType }}</span></ng-template
            >
            <ng-template appColumn="path" header="Path" let-l
              ><span class="subtle mono">{{ l.path }}</span></ng-template
            >
            <ng-template appColumn="status" header="Status" let-l
              ><app-status-badge [status]="l.status"
            /></ng-template>
            <ng-template appColumn="actions" header="" align="right" let-l>
              @if (canWrite && w.status === 'active') {
                <div class="row-actions">
                  @if (l.status === 'active') {
                    <button
                      class="btn btn-ghost btn-sm"
                      type="button"
                      [attr.aria-label]="'Add child location under ' + l.code"
                      (click)="openLocation(null, l)"
                    >
                      <lucide-icon [img]="Plus" [size]="14" />
                    </button>
                  }
                  <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    [attr.aria-label]="'Edit ' + l.code"
                    (click)="openLocation(l)"
                  >
                    <lucide-icon [img]="Pencil" [size]="14" />
                  </button>
                  @if (l.status === 'active') {
                    <button
                      class="btn btn-ghost btn-sm"
                      type="button"
                      (click)="setLocationStatus(l, 'archived')"
                    >
                      Archive
                    </button>
                  } @else {
                    <button
                      class="btn btn-ghost btn-sm"
                      type="button"
                      (click)="setLocationStatus(l, 'active')"
                    >
                      Activate
                    </button>
                  }
                </div>
              }
            </ng-template>
          </app-data-table>
        </section>
      </div>
    }

    @if (editOpen()) {
      <app-modal title="Edit warehouse" width="620px" (closed)="editOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="saveEdit()">
          <app-form-error [error]="formError()" />
          <app-warehouse-form [form]="form" />
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="editOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Save</button>
          </div>
        </form>
      </app-modal>
    }

    @if (locationOpen()) {
      <app-modal
        [title]="
          editingLocation() ? 'Edit location ' + editingLocation()!.code : 'Add storage location'
        "
        (closed)="locationOpen.set(false)"
      >
        <form [formGroup]="locationForm" (ngSubmit)="saveLocation()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field">
              <label for="loc-code" class="required">Code</label>
              <input
                id="loc-code"
                class="input mono"
                formControlName="code"
                placeholder="e.g. A-01-03"
              />
              <app-field-error [control]="locationForm.controls.code" label="Code" />
            </div>
            <div class="field">
              <label for="loc-type" class="required">Type</label>
              <select id="loc-type" class="select" formControlName="locationType">
                @for (t of locationTypes; track t) {
                  <option [value]="t">{{ t }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="loc-name" class="required">Name</label>
              <input id="loc-name" class="input" formControlName="name" />
              <app-field-error [control]="locationForm.controls.name" label="Name" />
            </div>
            <div class="field span-all">
              <label for="loc-parent">Parent location</label>
              <select id="loc-parent" class="select" formControlName="parentId">
                <option value="">— None (top level) —</option>
                @for (p of parentOptions(); track p.id) {
                  <option [value]="p.id">{{ p.path }} · {{ p.name }}</option>
                }
              </select>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="locationOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              {{ editingLocation() ? 'Save' : 'Add location' }}
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
  styles: `
    .tree-cell {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
    }
    .tree-branch {
      color: var(--color-text-subtle);
    }
    .row-actions {
      display: inline-flex;
      gap: var(--space-1);
    }
  `,
})
export class WarehouseDetailComponent implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly canWrite = inject(AuthService).hasPermission(Permission.WarehousesWrite);
  readonly Pencil = Pencil;
  readonly Plus = Plus;
  readonly locationTypes = LOCATION_TYPES;

  readonly warehouse = signal<WarehouseDetail | null>(null);
  readonly error = signal<string | null>(null);
  readonly editOpen = signal(false);
  readonly locationOpen = signal(false);
  readonly editingLocation = signal<StorageLocation | null>(null);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);
  readonly activeCount = computed(
    () => this.warehouse()?.locations.filter((l) => l.status === 'active').length ?? 0,
  );

  /** Valid parents: active locations that are neither the edited location nor one of its descendants. */
  readonly parentOptions = computed(() => {
    const all = this.warehouse()?.locations ?? [];
    const editing = this.editingLocation();
    return all.filter(
      (l) =>
        l.status === 'active' &&
        (!editing || (l.id !== editing.id && !l.path.startsWith(`${editing.path} / `))),
    );
  });

  readonly form = warehouseForm(this.fb);
  readonly locationForm = this.fb.group({
    code: [
      '',
      [
        Validators.required,
        Validators.maxLength(32),
        Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/),
      ],
    ],
    name: ['', [Validators.required, Validators.maxLength(120)]],
    locationType: ['bin'],
    parentId: [''],
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      const w = await firstValueFrom(this.api.get<WarehouseDetail>(`/warehouses/${this.id()}`));
      this.warehouse.set(w);
      this.breadcrumbs.setCurrentLabel(w.name);
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }

  private async mutate(
    call: () => Promise<WarehouseDetail>,
    success: string,
    close?: () => void,
  ): Promise<void> {
    this.saving.set(true);
    this.formError.set(null);
    try {
      this.warehouse.set(await call());
      this.toast.success(success);
      close?.();
    } catch (e) {
      const err = ApiError.from(e);
      this.formError.set(err);
      if (!close) this.toast.error(err.message);
    } finally {
      this.saving.set(false);
    }
  }

  openEdit(): void {
    const w = this.warehouse()!;
    this.form.reset({
      code: w.code,
      name: w.name,
      addressLine1: w.addressLine1 ?? '',
      city: w.city ?? '',
      postalCode: w.postalCode ?? '',
      countryCode: w.countryCode ?? '',
    });
    this.form.controls.code.disable();
    this.formError.set(null);
    this.editOpen.set(true);
  }

  saveEdit(): Promise<void> | void {
    if (this.form.invalid) return this.form.markAllAsTouched();
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.patch<WarehouseDetail>(`/warehouses/${this.id()}`, warehousePayload(this.form)),
        ),
      'Warehouse saved',
      () => this.editOpen.set(false),
    );
  }

  async setStatus(status: 'active' | 'archived'): Promise<void> {
    if (
      status === 'archived' &&
      !(await this.confirm.confirm({
        title: 'Archive warehouse?',
        message:
          'Archived warehouses cannot receive stock. Warehouses that still hold stock cannot be archived.',
        confirmLabel: 'Archive',
        danger: true,
      }))
    ) {
      return;
    }
    const action = status === 'archived' ? 'archive' : 'activate';
    await this.mutate(
      () =>
        firstValueFrom(this.api.post<WarehouseDetail>(`/warehouses/${this.id()}/${action}`, {})),
      status === 'archived' ? 'Warehouse archived' : 'Warehouse reactivated',
    );
  }

  /** Open the location dialog: edit `location`, or create one (optionally under `parent`). */
  openLocation(location: StorageLocation | null, parent?: StorageLocation): void {
    this.editingLocation.set(location);
    this.locationForm.reset({
      code: location?.code ?? '',
      name: location?.name ?? '',
      locationType: location?.locationType ?? 'bin',
      parentId: location ? (location.parentId ?? '') : (parent?.id ?? ''),
    });
    if (location) this.locationForm.controls.code.disable();
    else this.locationForm.controls.code.enable();
    this.formError.set(null);
    this.locationOpen.set(true);
  }

  saveLocation(): Promise<void> | void {
    if (this.locationForm.invalid) return this.locationForm.markAllAsTouched();
    const v = this.locationForm.getRawValue();
    const editing = this.editingLocation();
    const body = {
      name: v.name.trim(),
      locationType: v.locationType,
      parentId: v.parentId || null,
    };
    return this.mutate(
      () =>
        firstValueFrom(
          editing
            ? this.api.patch<WarehouseDetail>(
                `/warehouses/${this.id()}/locations/${editing.id}`,
                body,
              )
            : this.api.post<WarehouseDetail>(`/warehouses/${this.id()}/locations`, {
                ...body,
                code: v.code.trim(),
              }),
        ),
      editing ? 'Location saved' : 'Location added',
      () => this.locationOpen.set(false),
    );
  }

  async setLocationStatus(l: StorageLocation, status: 'active' | 'archived'): Promise<void> {
    const action = status === 'archived' ? 'archive' : 'activate';
    await this.mutate(
      () =>
        firstValueFrom(
          this.api.post<WarehouseDetail>(
            `/warehouses/${this.id()}/locations/${l.id}/${action}`,
            {},
          ),
        ),
      `Location ${l.code} ${status === 'archived' ? 'archived' : 'activated'}`,
    );
  }
}
