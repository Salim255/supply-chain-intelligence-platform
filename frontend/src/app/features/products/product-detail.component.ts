import { DatePipe, KeyValuePipe } from '@angular/common';
import { Component, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import {
  Category,
  ProductDetail,
  UnitOfMeasure,
  Variant,
  VariantDetail,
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
import { FieldErrorComponent, FormErrorComponent } from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { Pencil, Plus } from '../../shared/icons';
import { MoneyPipe, QuantityPipe } from '../../shared/pipes';

interface StockRow {
  warehouseCode: string;
  locationPath: string;
  onHand: number;
  reserved: number;
  blocked: number;
  available: number;
}

@Component({
  selector: 'app-product-detail',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    DatePipe,
    KeyValuePipe,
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
    MoneyPipe,
    QuantityPipe,
  ],
  template: `
    @if (error()) {
      <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
    } @else if (!product()) {
      <div class="card"><app-loading /></div>
    } @else {
      @let p = product()!;
      <div class="page">
        <app-page-header [title]="p.name" [subtitle]="p.brand ?? undefined">
          <app-status-badge [status]="p.status" />
          @if (canWrite) {
            <button class="btn btn-secondary" type="button" (click)="openEdit()">
              <lucide-icon [img]="Pencil" [size]="16" /> Edit
            </button>
            @if (p.status === 'active') {
              <button class="btn btn-secondary" type="button" (click)="setStatus('archive')">
                Archive
              </button>
            } @else {
              <button class="btn btn-secondary" type="button" (click)="setStatus('activate')">
                Activate
              </button>
            }
            <button class="btn btn-ghost danger" type="button" (click)="remove()">Delete</button>
          }
        </app-page-header>

        <section class="card">
          <div class="card-header"><h2>Product details</h2></div>
          <div class="card-body">
            <dl class="details">
              <div>
                <dt>Category</dt>
                <dd>{{ p.category?.name ?? '—' }}</dd>
              </div>
              <div>
                <dt>Brand</dt>
                <dd>{{ p.brand ?? '—' }}</dd>
              </div>
              <div>
                <dt>SKUs</dt>
                <dd>{{ p.variants.length }}</dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>{{ p.updatedAt | date: 'medium' }}</dd>
              </div>
              <div class="span-all">
                <dt>Description</dt>
                <dd class="description">{{ p.description ?? '—' }}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>SKUs</h2>
            @if (canWrite && p.status === 'active') {
              <button class="btn btn-primary btn-sm" type="button" (click)="openVariant(null)">
                <lucide-icon [img]="Plus" [size]="14" /> Add SKU
              </button>
            }
          </div>
          <app-data-table
            [rows]="p.variants"
            [clickable]="true"
            (rowActivated)="showVariant($event)"
            caption="SKUs"
            emptyTitle="No SKUs yet"
          >
            <ng-template appColumn="sku" header="SKU" let-v
              ><span class="mono strong">{{ v.sku }}</span></ng-template
            >
            <ng-template appColumn="name" header="Name" let-v>{{ v.name }}</ng-template>
            <ng-template appColumn="attributes" header="Attributes" let-v>
              @for (a of v.attributes | keyvalue; track a.key) {
                <span class="badge attr">{{ a.key }}: {{ a.value }}</span>
              }
            </ng-template>
            <ng-template appColumn="uom" header="Unit" let-v>{{
              v.unitOfMeasure.code
            }}</ng-template>
            <ng-template appColumn="status" header="Status" let-v
              ><app-status-badge [status]="v.status"
            /></ng-template>
          </app-data-table>
        </section>
      </div>
    }

    @if (editOpen()) {
      <app-modal title="Edit product" (closed)="editOpen.set(false)">
        <form [formGroup]="editForm" (ngSubmit)="saveEdit()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="e-name" class="required">Name</label>
              <input id="e-name" class="input" formControlName="name" />
              <app-field-error [control]="editForm.controls.name" label="Name" />
            </div>
            <div class="field">
              <label for="e-brand">Brand</label>
              <input id="e-brand" class="input" formControlName="brand" />
            </div>
            <div class="field">
              <label for="e-category">Category</label>
              <select id="e-category" class="select" formControlName="categoryId">
                <option value="">— None —</option>
                @for (c of categories(); track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="e-description">Description</label>
              <textarea
                id="e-description"
                class="textarea"
                formControlName="description"
              ></textarea>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="editOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Save</button>
          </div>
        </form>
      </app-modal>
    }

    @if (variantFormOpen()) {
      <app-modal
        [title]="editingVariant() ? 'Edit SKU ' + editingVariant()!.sku : 'Add SKU'"
        (closed)="variantFormOpen.set(false)"
      >
        <form [formGroup]="variantForm" (ngSubmit)="saveVariant()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field">
              <label for="s-sku" class="required">SKU code</label>
              <input
                id="s-sku"
                class="input mono"
                formControlName="sku"
                [readonly]="!!editingVariant()"
              />
              @if (editingVariant()) {
                <span class="field-hint">SKU codes cannot be changed after creation.</span>
              }
              <app-field-error [control]="variantForm.controls.sku" label="SKU code" />
            </div>
            <div class="field">
              <label for="s-uom" class="required">Unit of measure</label>
              <select id="s-uom" class="select" formControlName="unitOfMeasureId">
                @for (u of units(); track u.id) {
                  <option [value]="u.id">{{ u.code }} — {{ u.name }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="s-name" class="required">Name</label>
              <input id="s-name" class="input" formControlName="name" />
              <app-field-error [control]="variantForm.controls.name" label="Name" />
            </div>
            <div class="field">
              <label for="s-barcode">Barcode</label>
              <input id="s-barcode" class="input" formControlName="barcode" />
            </div>
            <div class="field">
              <label for="s-attrs">Attributes</label>
              <input
                id="s-attrs"
                class="input"
                formControlName="attributes"
                placeholder="RAM=16 GB; Colour=Black"
              />
              <span class="field-hint">Key=value pairs separated by semicolons.</span>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="variantFormOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Save SKU</button>
          </div>
        </form>
      </app-modal>
    }

    @if (variantDetail(); as v) {
      <app-modal [title]="'SKU ' + v.sku" width="760px" (closed)="variantDetail.set(null)">
        <dl class="details">
          <div>
            <dt>Name</dt>
            <dd>{{ v.name }}</dd>
          </div>
          <div>
            <dt>Unit</dt>
            <dd>{{ v.unitOfMeasure.name }}</dd>
          </div>
          <div>
            <dt>Barcode</dt>
            <dd>{{ v.barcode ?? '—' }}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd><app-status-badge [status]="v.status" /></dd>
          </div>
        </dl>
        <h3 class="section-title">Suppliers</h3>
        <app-data-table
          [rows]="v.suppliers"
          caption="Supplier offers"
          emptyTitle="No supplier offers this SKU yet"
        >
          <ng-template appColumn="supplier" header="Supplier" let-s>
            <a [routerLink]="['/suppliers', s.supplierId]">{{ s.supplierName }}</a>
            @if (s.isPreferred) {
              <span class="badge badge-primary">Preferred</span>
            }
          </ng-template>
          <ng-template appColumn="price" header="Price" align="right" let-s>{{
            s.purchasePrice | money: s.currency
          }}</ng-template>
          <ng-template appColumn="lead" header="Lead time" align="right" let-s
            >{{ s.leadTimeDays }} days</ng-template
          >
          <ng-template appColumn="moq" header="MOQ" align="right" let-s>{{
            s.minOrderQuantity | qty
          }}</ng-template>
        </app-data-table>
        <h3 class="section-title">Stock by location</h3>
        <app-data-table
          [rows]="stock()"
          caption="Stock"
          emptyTitle="No stock recorded for this SKU"
        >
          <ng-template appColumn="loc" header="Location" let-b
            >{{ b.warehouseCode }} · {{ b.locationPath }}</ng-template
          >
          <ng-template appColumn="onhand" header="On hand" align="right" let-b>{{
            b.onHand | qty
          }}</ng-template>
          <ng-template appColumn="available" header="Available" align="right" let-b>{{
            b.available | qty
          }}</ng-template>
        </app-data-table>
        @if (canWrite) {
          <div class="form-actions">
            @if (v.status === 'active') {
              <button
                class="btn btn-secondary"
                type="button"
                (click)="setVariantStatus(v, 'archive')"
              >
                Archive SKU
              </button>
            } @else {
              <button
                class="btn btn-secondary"
                type="button"
                (click)="setVariantStatus(v, 'activate')"
              >
                Activate SKU
              </button>
            }
            <button class="btn btn-primary" type="button" (click)="openVariant(v)">Edit SKU</button>
          </div>
        }
      </app-modal>
    }
  `,
  styles: `
    .danger {
      color: var(--color-danger);
    }
    .strong {
      font-weight: var(--weight-semibold);
    }
    .attr {
      margin: 0 var(--space-1) var(--space-1) 0;
    }
    .section-title {
      font-size: var(--text-md);
      margin: var(--space-5) 0 var(--space-2);
    }
    .span-all {
      grid-column: 1 / -1;
    }
    .description {
      white-space: pre-wrap;
      font-weight: var(--weight-regular);
    }
  `,
})
export class ProductDetailComponent implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  readonly canWrite = this.auth.hasPermission(Permission.ProductsWrite);
  private readonly canReadStock = this.auth.hasPermission(Permission.InventoryRead);

  readonly Pencil = Pencil;
  readonly Plus = Plus;
  readonly product = signal<ProductDetail | null>(null);
  readonly error = signal<string | null>(null);
  readonly categories = signal<Category[]>([]);
  readonly units = signal<UnitOfMeasure[]>([]);
  readonly editOpen = signal(false);
  readonly variantFormOpen = signal(false);
  readonly editingVariant = signal<Variant | null>(null);
  readonly variantDetail = signal<VariantDetail | null>(null);
  readonly stock = signal<StockRow[]>([]);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);

  readonly editForm = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    brand: [''],
    categoryId: [''],
    description: [''],
  });
  readonly variantForm = this.fb.group({
    sku: [
      '',
      [
        Validators.required,
        Validators.maxLength(64),
        Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
      ],
    ],
    name: ['', [Validators.required, Validators.maxLength(200)]],
    unitOfMeasureId: ['', Validators.required],
    barcode: [''],
    attributes: [''],
  });

  async ngOnInit(): Promise<void> {
    await this.load();
    const [categories, units] = await Promise.all([
      firstValueFrom(this.api.get<Category[]>('/product-categories')),
      firstValueFrom(this.api.get<UnitOfMeasure[]>('/units-of-measure')),
    ]);
    this.categories.set(categories);
    this.units.set(units);
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      const product = await firstValueFrom(this.api.get<ProductDetail>(`/products/${this.id()}`));
      this.product.set(product);
      this.breadcrumbs.setCurrentLabel(product.name);
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }

  openEdit(): void {
    const p = this.product()!;
    this.editForm.reset({
      name: p.name,
      brand: p.brand ?? '',
      categoryId: p.category?.id ?? '',
      description: p.description ?? '',
    });
    this.formError.set(null);
    this.editOpen.set(true);
  }

  async saveEdit(): Promise<void> {
    if (this.editForm.invalid) return this.editForm.markAllAsTouched();
    const v = this.editForm.getRawValue();
    await this.mutate(
      () =>
        this.api.patch<ProductDetail>(`/products/${this.id()}`, {
          name: v.name.trim(),
          brand: v.brand.trim() || null,
          categoryId: v.categoryId || null,
          description: v.description.trim() || null,
        }),
      'Product saved',
      () => this.editOpen.set(false),
    );
  }

  async setStatus(action: 'archive' | 'activate'): Promise<void> {
    if (action === 'archive') {
      const ok = await this.confirm.confirm({
        title: 'Archive product?',
        message:
          'The product and all its SKUs will be archived. They stay in history and can be reactivated.',
        confirmLabel: 'Archive',
      });
      if (!ok) return;
    }
    await this.mutate(
      () => this.api.post<ProductDetail>(`/products/${this.id()}/${action}`),
      action === 'archive' ? 'Product archived' : 'Product activated',
    );
  }

  async remove(): Promise<void> {
    const ok = await this.confirm.confirm({
      title: 'Delete product?',
      message:
        'Only products that were never used can be deleted. Products referenced by suppliers, stock or orders must be archived instead.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.delete(`/products/${this.id()}`));
      this.toast.success('Product deleted');
      await this.router.navigate(['/products']);
    } catch (e) {
      this.toast.error(ApiError.from(e).message);
    }
  }

  openVariant(variant: Variant | null): void {
    this.variantDetail.set(null);
    this.editingVariant.set(variant);
    this.formError.set(null);
    this.variantForm.reset({
      sku: variant?.sku ?? '',
      name: variant?.name ?? '',
      unitOfMeasureId:
        variant?.unitOfMeasure.id ?? this.units().find((u) => u.code === 'EA')?.id ?? '',
      barcode: variant?.barcode ?? '',
      attributes: variant
        ? Object.entries(variant.attributes)
            .map(([k, v]) => `${k}=${v}`)
            .join('; ')
        : '',
    });
    this.variantFormOpen.set(true);
  }

  private parseAttributes(text: string): Record<string, string> {
    const result: Record<string, string> = {};
    for (const part of text.split(';')) {
      const [key, ...rest] = part.split('=');
      if (key?.trim() && rest.length) result[key.trim()] = rest.join('=').trim();
    }
    return result;
  }

  async saveVariant(): Promise<void> {
    if (this.variantForm.invalid) return this.variantForm.markAllAsTouched();
    const v = this.variantForm.getRawValue();
    const body = {
      name: v.name.trim(),
      unitOfMeasureId: v.unitOfMeasureId,
      barcode: v.barcode.trim() || (this.editingVariant() ? null : undefined),
      attributes: this.parseAttributes(v.attributes),
    };
    const editing = this.editingVariant();
    this.saving.set(true);
    this.formError.set(null);
    try {
      if (editing) await firstValueFrom(this.api.patch(`/variants/${editing.id}`, body));
      else
        await firstValueFrom(
          this.api.post(`/products/${this.id()}/variants`, { ...body, sku: v.sku.trim() }),
        );
      this.toast.success(editing ? 'SKU saved' : `SKU ${v.sku.toUpperCase()} added`);
      this.variantFormOpen.set(false);
      await this.load();
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }

  async showVariant(variant: Variant): Promise<void> {
    try {
      this.stock.set([]);
      this.variantDetail.set(
        await firstValueFrom(this.api.get<VariantDetail>(`/variants/${variant.id}`)),
      );
      if (this.canReadStock) {
        const balances = await firstValueFrom(
          this.api.get<{ items: StockRow[] }>('/inventory/balances', {
            productVariantId: variant.id,
            pageSize: 100,
          }),
        ).catch(() => ({ items: [] as StockRow[] }));
        this.stock.set(balances.items);
      }
    } catch (e) {
      this.toast.error(ApiError.from(e).message);
    }
  }

  async setVariantStatus(variant: VariantDetail, action: 'archive' | 'activate'): Promise<void> {
    try {
      this.variantDetail.set(
        await firstValueFrom(this.api.post<VariantDetail>(`/variants/${variant.id}/${action}`)),
      );
      this.toast.success(action === 'archive' ? 'SKU archived' : 'SKU activated');
      await this.load();
    } catch (e) {
      this.toast.error(ApiError.from(e).message);
    }
  }

  private async mutate(
    call: () => ReturnType<ApiService['post']>,
    success: string,
    after?: () => void,
  ): Promise<void> {
    this.saving.set(true);
    this.formError.set(null);
    try {
      const product = (await firstValueFrom(call())) as ProductDetail;
      this.product.set(product);
      this.toast.success(success);
      after?.();
    } catch (e) {
      const err = ApiError.from(e);
      this.formError.set(err);
      if (!this.editOpen()) this.toast.error(err.message);
    } finally {
      this.saving.set(false);
    }
  }
}
