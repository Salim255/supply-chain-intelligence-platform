import { Component, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { SupplierDetail, Variant } from '../../core/api/models';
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
import { Pencil, Plus, Trash2 } from '../../shared/icons';
import { JoinPipe, MoneyPipe, QuantityPipe } from '../../shared/pipes';
import { SupplierFormComponent, supplierForm, supplierPayload } from './supplier-form';

@Component({
  selector: 'app-supplier-detail',
  imports: [
    JoinPipe,
    ReactiveFormsModule,
    RouterLink,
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
    SupplierFormComponent,
    MoneyPipe,
    QuantityPipe,
  ],
  template: `
    @if (error()) {
      <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
    } @else if (!supplier()) {
      <div class="card"><app-loading /></div>
    } @else {
      @let s = supplier()!;
      <div class="page">
        <app-page-header [title]="s.name" [subtitle]="s.code">
          <app-status-badge [status]="s.status" />
          @if (canWrite) {
            <label class="sr-only" for="supplier-status">Supplier status</label>
            <select
              id="supplier-status"
              class="select status-select"
              [value]="s.status"
              (change)="setStatus($any($event.target).value)"
            >
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="archived">Archived</option>
            </select>
            <button class="btn btn-secondary" type="button" (click)="openEdit()">
              <lucide-icon [img]="Pencil" [size]="16" /> Edit
            </button>
          }
        </app-page-header>

        <div class="grid-2">
          <section class="card">
            <div class="card-header"><h2>Supplier information</h2></div>
            <div class="card-body">
              <dl class="details">
                <div>
                  <dt>Email</dt>
                  <dd>{{ s.email ?? '—' }}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{{ s.phone ?? '—' }}</dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>{{ [s.addressLine1, s.city, s.countryCode] | join: ', ' }}</dd>
                </div>
                <div>
                  <dt>Currency</dt>
                  <dd>{{ s.currency }}</dd>
                </div>
                <div>
                  <dt>Payment terms</dt>
                  <dd>{{ s.paymentTermsDays }} days</dd>
                </div>
                <div>
                  <dt>Website</dt>
                  <dd>{{ s.website ?? '—' }}</dd>
                </div>
              </dl>
              @if (s.notes) {
                <p class="notes">{{ s.notes }}</p>
              }
            </div>
          </section>

          <section class="card">
            <div class="card-header">
              <h2>Contacts</h2>
              @if (canWrite) {
                <button class="btn btn-secondary btn-sm" type="button" (click)="openContact()">
                  <lucide-icon [img]="Plus" [size]="14" /> Add contact
                </button>
              }
            </div>
            <app-data-table [rows]="s.contacts" caption="Contacts" emptyTitle="No contacts">
              <ng-template appColumn="name" header="Name" let-c>
                {{ c.name }}
                @if (c.isPrimary) {
                  <span class="badge badge-primary">Primary</span>
                }
                <div class="subtle">{{ c.roleTitle }}</div>
              </ng-template>
              <ng-template appColumn="email" header="Email / phone" let-c
                >{{ c.email ?? '' }}
                <div class="subtle">{{ c.phone }}</div></ng-template
              >
              <ng-template appColumn="actions" header="" align="right" let-c>
                @if (canWrite) {
                  <button
                    class="btn btn-ghost btn-icon btn-sm"
                    type="button"
                    [attr.aria-label]="'Remove contact ' + c.name"
                    (click)="removeContact(c.id)"
                  >
                    <lucide-icon [img]="Trash2" [size]="14" />
                  </button>
                }
              </ng-template>
            </app-data-table>
          </section>
        </div>

        <section class="card">
          <div class="card-header">
            <div>
              <h2>Product catalog</h2>
              <p class="subtle">
                SKUs this supplier can deliver, with purchase price, lead time and minimum order
                quantity.
              </p>
            </div>
            @if (canWrite && s.status !== 'archived') {
              <button class="btn btn-primary btn-sm" type="button" (click)="openOffer()">
                <lucide-icon [img]="Plus" [size]="14" /> Add SKU
              </button>
            }
          </div>
          <app-data-table
            [rows]="s.products"
            caption="Supplier catalog"
            emptyTitle="No SKUs in this supplier's catalog yet"
          >
            <ng-template appColumn="sku" header="SKU" let-p>
              <a [routerLink]="['/products']" [queryParams]="{}" class="mono">{{ p.sku }}</a>
              <div class="subtle">{{ p.productName }} · {{ p.variantName }}</div>
            </ng-template>
            <ng-template appColumn="ssku" header="Supplier SKU" let-p
              ><span class="mono">{{ p.supplierSku ?? '—' }}</span></ng-template
            >
            <ng-template appColumn="price" header="Purchase price" align="right" let-p>{{
              p.purchasePrice | money: p.currency : 4
            }}</ng-template>
            <ng-template appColumn="lead" header="Lead time" align="right" let-p
              >{{ p.leadTimeDays }} days</ng-template
            >
            <ng-template appColumn="moq" header="Min. order" align="right" let-p
              >{{ p.minOrderQuantity | qty }} {{ p.unitOfMeasure }}</ng-template
            >
            <ng-template appColumn="flags" header="" let-p>
              @if (p.isPreferred) {
                <span class="badge badge-primary">Preferred</span>
              }
              @if (p.status !== 'active') {
                <app-status-badge [status]="p.status" />
              }
            </ng-template>
            <ng-template appColumn="actions" header="" align="right" let-p>
              @if (canWrite) {
                <button
                  class="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  [attr.aria-label]="'Remove ' + p.sku"
                  (click)="removeOffer(p.id, p.sku)"
                >
                  <lucide-icon [img]="Trash2" [size]="14" />
                </button>
              }
            </ng-template>
          </app-data-table>
        </section>
      </div>
    }

    @if (editOpen()) {
      <app-modal title="Edit supplier" width="680px" (closed)="editOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="saveEdit()">
          <app-form-error [error]="formError()" />
          <app-supplier-form [form]="form" />
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="editOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Save</button>
          </div>
        </form>
      </app-modal>
    }

    @if (contactOpen()) {
      <app-modal title="Add contact" (closed)="contactOpen.set(false)">
        <form [formGroup]="contactForm" (ngSubmit)="saveContact()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="c-name" class="required">Name</label>
              <input id="c-name" class="input" formControlName="name" />
              <app-field-error [control]="contactForm.controls.name" label="Name" />
            </div>
            <div class="field">
              <label for="c-role">Role</label
              ><input id="c-role" class="input" formControlName="roleTitle" />
            </div>
            <div class="field">
              <label for="c-phone">Phone</label
              ><input id="c-phone" class="input" formControlName="phone" />
            </div>
            <div class="field span-all">
              <label for="c-email">Email</label>
              <input id="c-email" class="input" type="email" formControlName="email" />
              <app-field-error [control]="contactForm.controls.email" label="Email" />
            </div>
            <label class="checkbox span-all"
              ><input type="checkbox" formControlName="isPrimary" /> Primary contact</label
            >
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="contactOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Add contact</button>
          </div>
        </form>
      </app-modal>
    }

    @if (offerOpen()) {
      <app-modal title="Add SKU to supplier catalog" (closed)="offerOpen.set(false)">
        <form [formGroup]="offerForm" (ngSubmit)="saveOffer()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="offer-sku" class="required">SKU</label>
              <app-sku-picker inputId="offer-sku" (selected)="pickVariant($event)" />
              @if (offerForm.touched && !offerForm.controls.productVariantId.value) {
                <span class="field-error">Select a SKU.</span>
              }
            </div>
            <div class="field">
              <label for="offer-price" class="required"
                >Purchase price ({{ supplier()?.currency }})</label
              >
              <input
                id="offer-price"
                class="input input-number"
                inputmode="decimal"
                formControlName="purchasePrice"
                placeholder="50.00"
              />
              <app-field-error
                [control]="offerForm.controls.purchasePrice"
                label="Purchase price"
              />
            </div>
            <div class="field">
              <label for="offer-supplier-sku">Supplier SKU</label>
              <input id="offer-supplier-sku" class="input" formControlName="supplierSku" />
            </div>
            <div class="field">
              <label for="offer-lead" class="required">Lead time (days)</label>
              <input
                id="offer-lead"
                class="input input-number"
                type="number"
                formControlName="leadTimeDays"
              />
              <app-field-error [control]="offerForm.controls.leadTimeDays" label="Lead time" />
            </div>
            <div class="field">
              <label for="offer-moq" class="required">Minimum order quantity</label>
              <input
                id="offer-moq"
                class="input input-number"
                type="number"
                formControlName="minOrderQuantity"
              />
              <app-field-error
                [control]="offerForm.controls.minOrderQuantity"
                label="Minimum order quantity"
              />
            </div>
            <label class="checkbox span-all"
              ><input type="checkbox" formControlName="isPreferred" /> Preferred supplier for this
              SKU</label
            >
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="offerOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Add to catalog
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
  styles: `
    .status-select {
      width: auto;
    }
    .notes {
      margin-top: var(--space-4);
      white-space: pre-wrap;
      color: var(--color-text-muted);
    }
  `,
})
export class SupplierDetailComponent implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly canWrite = inject(AuthService).hasPermission(Permission.SuppliersWrite);
  readonly Pencil = Pencil;
  readonly Plus = Plus;
  readonly Trash2 = Trash2;
  readonly supplier = signal<SupplierDetail | null>(null);
  readonly error = signal<string | null>(null);
  readonly editOpen = signal(false);
  readonly contactOpen = signal(false);
  readonly offerOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);
  private readonly picker = viewChild(SkuPickerComponent);

  readonly form = supplierForm(this.fb);
  readonly contactForm = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    roleTitle: [''],
    email: ['', Validators.email],
    phone: [''],
    isPrimary: [false],
  });
  readonly offerForm = this.fb.group({
    productVariantId: ['', Validators.required],
    purchasePrice: ['', [Validators.required, moneyValidator]],
    supplierSku: [''],
    leadTimeDays: [
      14,
      [Validators.required, Validators.min(0), Validators.max(3650), integerValidator],
    ],
    minOrderQuantity: [1, [Validators.required, Validators.min(1), integerValidator]],
    isPreferred: [false],
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      const s = await firstValueFrom(this.api.get<SupplierDetail>(`/suppliers/${this.id()}`));
      this.supplier.set(s);
      this.breadcrumbs.setCurrentLabel(s.name);
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }

  private async mutate(
    call: () => Promise<SupplierDetail>,
    success: string,
    close?: () => void,
  ): Promise<void> {
    this.saving.set(true);
    this.formError.set(null);
    try {
      this.supplier.set(await call());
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
    const s = this.supplier()!;
    this.form.reset({
      code: s.code,
      name: s.name,
      email: s.email ?? '',
      phone: s.phone ?? '',
      website: s.website ?? '',
      addressLine1: s.addressLine1 ?? '',
      city: s.city ?? '',
      countryCode: s.countryCode ?? '',
      currency: s.currency,
      paymentTermsDays: s.paymentTermsDays,
      notes: s.notes ?? '',
    });
    this.formError.set(null);
    this.editOpen.set(true);
  }

  saveEdit(): Promise<void> | void {
    if (this.form.invalid) return this.form.markAllAsTouched();
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.patch<SupplierDetail>(`/suppliers/${this.id()}`, supplierPayload(this.form)),
        ),
      'Supplier saved',
      () => this.editOpen.set(false),
    );
  }

  setStatus(status: string): Promise<void> {
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.patch<SupplierDetail>(`/suppliers/${this.id()}/status`, { status }),
        ),
      'Supplier status updated',
    );
  }

  openContact(): void {
    this.contactForm.reset({ isPrimary: !this.supplier()!.contacts.length });
    this.formError.set(null);
    this.contactOpen.set(true);
  }

  saveContact(): Promise<void> | void {
    if (this.contactForm.invalid) return this.contactForm.markAllAsTouched();
    const v = this.contactForm.getRawValue();
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.post<SupplierDetail>(`/suppliers/${this.id()}/contacts`, {
            name: v.name.trim(),
            roleTitle: v.roleTitle.trim() || undefined,
            email: v.email.trim() || undefined,
            phone: v.phone.trim() || undefined,
            isPrimary: v.isPrimary,
          }),
        ),
      'Contact added',
      () => this.contactOpen.set(false),
    );
  }

  async removeContact(contactId: string): Promise<void> {
    if (
      !(await this.confirm.confirm({
        title: 'Remove contact?',
        message: 'The contact will be removed.',
        confirmLabel: 'Remove',
        danger: true,
      }))
    )
      return;
    await this.mutate(
      () =>
        firstValueFrom(
          this.api.delete<SupplierDetail>(`/suppliers/${this.id()}/contacts/${contactId}`),
        ),
      'Contact removed',
    );
  }

  openOffer(): void {
    this.offerForm.reset({ leadTimeDays: 14, minOrderQuantity: 1, isPreferred: false });
    this.picker()?.reset();
    this.formError.set(null);
    this.offerOpen.set(true);
  }

  pickVariant(v: Variant): void {
    this.offerForm.controls.productVariantId.setValue(v.id);
  }

  saveOffer(): Promise<void> | void {
    if (this.offerForm.invalid) return this.offerForm.markAllAsTouched();
    const v = this.offerForm.getRawValue();
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.post<SupplierDetail>(`/suppliers/${this.id()}/products`, {
            productVariantId: v.productVariantId,
            purchasePrice: String(v.purchasePrice).trim(),
            supplierSku: v.supplierSku.trim() || undefined,
            leadTimeDays: Number(v.leadTimeDays),
            minOrderQuantity: Number(v.minOrderQuantity),
            isPreferred: v.isPreferred,
          }),
        ),
      'SKU added to the supplier catalog',
      () => this.offerOpen.set(false),
    );
  }

  async removeOffer(offerId: string, sku: string): Promise<void> {
    if (
      !(await this.confirm.confirm({
        title: `Remove ${sku}?`,
        message: 'The SKU will be removed from this supplier catalog.',
        confirmLabel: 'Remove',
        danger: true,
      }))
    )
      return;
    await this.mutate(
      () =>
        firstValueFrom(
          this.api.delete<SupplierDetail>(`/suppliers/${this.id()}/products/${offerId}`),
        ),
      'SKU removed from catalog',
    );
  }
}
