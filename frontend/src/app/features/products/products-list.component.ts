import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { Category, ProductDetail, ProductListItem, UnitOfMeasure } from '../../core/api/models';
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
import { FolderTree, Plus } from '../../shared/icons';
import { ListState } from '../../shared/list-state';

@Component({
  selector: 'app-products-list',
  imports: [
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeaderComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    StatusBadgeComponent,
    ModalComponent,
    FieldErrorComponent,
    FormErrorComponent,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Products"
        subtitle="Commercial items and their SKUs (specific variations)"
      >
        @if (canWrite) {
          <button class="btn btn-secondary" type="button" (click)="categoriesOpen.set(true)">
            <lucide-icon [img]="FolderTree" [size]="16" /> Categories
          </button>
          <button class="btn btn-primary" type="button" (click)="openCreate()">
            <lucide-icon [img]="Plus" [size]="16" /> New product
          </button>
        }
      </app-page-header>

      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search name, brand or SKU…"
            aria-label="Search products"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by category"
            (change)="list.setFilter('categoryId', $any($event.target).value || undefined)"
          >
            <option value="">All categories</option>
            @for (c of categories(); track c.id) {
              <option [value]="c.id">{{ c.name }}</option>
            }
          </select>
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
          caption="Products"
          emptyTitle="No products found"
          emptyMessage="Create a product and its SKUs to start building the catalog."
        >
          <ng-template appColumn="name" header="Product" let-p>
            <strong>{{ p.name }}</strong>
            @if (p.brand) {
              <div class="subtle">{{ p.brand }}</div>
            }
          </ng-template>
          <ng-template appColumn="category" header="Category" let-p>{{
            p.category?.name ?? '—'
          }}</ng-template>
          <ng-template appColumn="skus" header="SKUs" let-p>
            <span class="mono">{{ p.skus.join(', ') }}</span>
            @if (p.variantCount > p.skus.length) {
              <span class="subtle"> +{{ p.variantCount - p.skus.length }} more</span>
            }
          </ng-template>
          <ng-template appColumn="count" header="Variants" align="right" let-p>{{
            p.variantCount
          }}</ng-template>
          <ng-template appColumn="status" header="Status" let-p
            ><app-status-badge [status]="p.status"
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
      <app-modal title="New product" width="640px" (closed)="createOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="p-name" class="required">Product name</label>
              <input id="p-name" class="input" formControlName="name" />
              <app-field-error [control]="form.controls.name" label="Product name" />
            </div>
            <div class="field">
              <label for="p-brand">Brand</label>
              <input id="p-brand" class="input" formControlName="brand" />
            </div>
            <div class="field">
              <label for="p-category">Category</label>
              <select id="p-category" class="select" formControlName="categoryId">
                <option value="">— None —</option>
                @for (c of categories(); track c.id) {
                  <option [value]="c.id">{{ c.name }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="p-description">Description</label>
              <textarea
                id="p-description"
                class="textarea"
                formControlName="description"
              ></textarea>
            </div>
          </div>
          <h3 class="section-title">First SKU</h3>
          <p class="field-hint">
            A SKU identifies one specific variation (for example 16 GB vs 32 GB RAM). Add more SKUs
            on the product page.
          </p>
          <div class="form-grid">
            <div class="field">
              <label for="v-sku" class="required">SKU code</label>
              <input
                id="v-sku"
                class="input mono"
                formControlName="sku"
                placeholder="e.g. LAP-14-16GB"
              />
              <app-field-error [control]="form.controls.sku" label="SKU code" />
            </div>
            <div class="field">
              <label for="v-uom" class="required">Unit of measure</label>
              <select id="v-uom" class="select" formControlName="unitOfMeasureId">
                @for (u of units(); track u.id) {
                  <option [value]="u.id">{{ u.code }} — {{ u.name }}</option>
                }
              </select>
            </div>
            <div class="field span-all">
              <label for="v-name" class="required">SKU name</label>
              <input id="v-name" class="input" formControlName="variantName" />
              <app-field-error [control]="form.controls.variantName" label="SKU name" />
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="createOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Create product
            </button>
          </div>
        </form>
      </app-modal>
    }

    @if (categoriesOpen()) {
      <app-modal title="Product categories" (closed)="categoriesOpen.set(false)">
        <app-form-error [error]="formError()" />
        <form class="inline-form" (submit)="$event.preventDefault(); addCategory()">
          <label class="sr-only" for="c-name">New category name</label>
          <input
            id="c-name"
            class="input"
            placeholder="New category name"
            [value]="newCategory()"
            (input)="newCategory.set($any($event.target).value)"
          />
          <button class="btn btn-primary" type="submit" [disabled]="!newCategory().trim()">
            Add
          </button>
        </form>
        <ul class="category-list">
          @for (c of categories(); track c.id) {
            <li>
              <span>{{ c.name }}</span>
              <span class="subtle"
                >{{ c.productCount }} product{{ c.productCount === 1 ? '' : 's' }}</span
              >
            </li>
          } @empty {
            <li class="muted">No categories yet.</li>
          }
        </ul>
      </app-modal>
    }
  `,
  styles: `
    .section-title {
      font-size: var(--text-md);
      margin-top: var(--space-5);
    }
    .inline-form {
      display: flex;
      gap: var(--space-2);
      margin-bottom: var(--space-4);
    }
    .category-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .category-list li {
      display: flex;
      justify-content: space-between;
      padding: var(--space-2) 0;
      border-bottom: var(--border-width) solid var(--color-border);
    }
  `,
})
export class ProductsListComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly canWrite = inject(AuthService).hasPermission(Permission.ProductsWrite);

  readonly Plus = Plus;
  readonly FolderTree = FolderTree;
  readonly list = new ListState<ProductListItem, { categoryId?: string; status?: string }>(
    (q) => this.api.get<Page<ProductListItem>>('/products', q),
    {},
  );
  readonly categories = signal<Category[]>([]);
  readonly units = signal<UnitOfMeasure[]>([]);
  readonly createOpen = signal(false);
  readonly categoriesOpen = signal(false);
  readonly newCategory = signal('');
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);

  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    brand: [''],
    categoryId: [''],
    description: [''],
    sku: [
      '',
      [
        Validators.required,
        Validators.maxLength(64),
        Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
      ],
    ],
    variantName: ['', [Validators.required, Validators.maxLength(200)]],
    unitOfMeasureId: ['', Validators.required],
  });

  async ngOnInit(): Promise<void> {
    this.list.load();
    await this.loadReferenceData();
  }

  private async loadReferenceData(): Promise<void> {
    const [categories, units] = await Promise.all([
      firstValueFrom(this.api.get<Category[]>('/product-categories')),
      firstValueFrom(this.api.get<UnitOfMeasure[]>('/units-of-measure')),
    ]);
    this.categories.set(categories);
    this.units.set(units);
  }

  open(product: ProductListItem): void {
    void this.router.navigate(['/products', product.id]);
  }

  openCreate(): void {
    this.form.reset({ unitOfMeasureId: this.units().find((u) => u.code === 'EA')?.id ?? '' });
    this.formError.set(null);
    this.createOpen.set(true);
  }

  async create(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    const v = this.form.getRawValue();
    this.saving.set(true);
    this.formError.set(null);
    try {
      const product = await firstValueFrom(
        this.api.post<ProductDetail>('/products', {
          name: v.name.trim(),
          brand: v.brand.trim() || undefined,
          categoryId: v.categoryId || undefined,
          description: v.description.trim() || undefined,
          variants: [
            { sku: v.sku.trim(), name: v.variantName.trim(), unitOfMeasureId: v.unitOfMeasureId },
          ],
        }),
      );
      this.toast.success(`Product "${product.name}" created`);
      this.createOpen.set(false);
      await this.router.navigate(['/products', product.id]);
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }

  async addCategory(): Promise<void> {
    const name = this.newCategory().trim();
    if (!name) return;
    this.formError.set(null);
    try {
      await firstValueFrom(this.api.post('/product-categories', { name }));
      this.newCategory.set('');
      this.toast.success(`Category "${name}" created`);
      await this.loadReferenceData();
    } catch (e) {
      this.formError.set(ApiError.from(e));
    }
  }
}
