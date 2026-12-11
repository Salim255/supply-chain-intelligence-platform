import { Component, inject, input, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { Customer } from '../../core/api/models';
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
import { Pencil, Plus, Trash2 } from '../../shared/icons';
import { JoinPipe } from '../../shared/pipes';
import { CustomerFormComponent, customerForm, customerPayload } from './customer-form';

@Component({
  selector: 'app-customer-detail',
  imports: [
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
    CustomerFormComponent,
    JoinPipe,
  ],
  template: `
    @if (error()) {
      <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
    } @else if (!customer()) {
      <div class="card"><app-loading /></div>
    } @else {
      @let c = customer()!;
      <div class="page">
        <app-page-header [title]="c.name" [subtitle]="c.code">
          <app-status-badge [status]="c.status" />
          @if (canWrite) {
            <label class="sr-only" for="customer-status">Customer status</label>
            <select
              id="customer-status"
              class="select status-select"
              [value]="c.status"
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
          @if (canSell && c.status === 'active') {
            <a class="btn btn-primary" routerLink="/sales/orders" [queryParams]="{ newFor: c.id }"
              >New sales order</a
            >
          }
        </app-page-header>

        <section class="card">
          <div class="card-body">
            <dl class="details">
              <div>
                <dt>Email</dt>
                <dd>{{ c.email ?? '—' }}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{{ c.phone ?? '—' }}</dd>
              </div>
              <div>
                <dt>Tax / VAT number</dt>
                <dd>{{ c.taxId ?? '—' }}</dd>
              </div>
              <div>
                <dt>Currency</dt>
                <dd>{{ c.currency }}</dd>
              </div>
              <div>
                <dt>Payment terms</dt>
                <dd>{{ c.paymentTermsDays }} days</dd>
              </div>
              <div>
                <dt>Draft sales orders</dt>
                <dd>
                  <a routerLink="/sales/orders" [queryParams]="{ customerId: c.id }">{{
                    c.draftOrders
                  }}</a>
                </dd>
              </div>
            </dl>
            @if (c.notes) {
              <p class="notes">{{ c.notes }}</p>
            }
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h2>Addresses</h2>
            @if (canWrite) {
              <button class="btn btn-secondary btn-sm" type="button" (click)="openAddress()">
                <lucide-icon [img]="Plus" [size]="14" /> Add address
              </button>
            }
          </div>
          <app-data-table
            [rows]="c.addresses"
            caption="Addresses"
            emptyTitle="No addresses"
            emptyMessage="Add a shipping address to use it on sales orders."
          >
            <ng-template appColumn="type" header="Type" let-a>
              <span class="badge">{{ a.addressType }}</span>
              @if (a.isDefault) {
                <span class="badge badge-primary">Default</span>
              }
            </ng-template>
            <ng-template appColumn="label" header="Label" let-a>{{ a.label ?? '—' }}</ng-template>
            <ng-template appColumn="address" header="Address" let-a>
              {{ [a.line1, a.line2] | join: ', ' }}
              <div class="subtle">{{ [a.postalCode, a.city, a.countryCode] | join: ' ' }}</div>
            </ng-template>
            <ng-template appColumn="actions" header="" align="right" let-a>
              @if (canWrite) {
                <button
                  class="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  [attr.aria-label]="'Remove address ' + a.line1"
                  (click)="removeAddress(a.id)"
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
      <app-modal title="Edit customer" width="680px" (closed)="editOpen.set(false)">
        <form [formGroup]="form" (ngSubmit)="saveEdit()">
          <app-form-error [error]="formError()" />
          <app-customer-form [form]="form" />
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="editOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Save</button>
          </div>
        </form>
      </app-modal>
    }

    @if (addressOpen()) {
      <app-modal title="Add address" (closed)="addressOpen.set(false)">
        <form [formGroup]="addressForm" (ngSubmit)="saveAddress()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field">
              <label for="ad-type" class="required">Type</label>
              <select id="ad-type" class="select" formControlName="addressType">
                <option value="shipping">Shipping</option>
                <option value="billing">Billing</option>
              </select>
            </div>
            <div class="field">
              <label for="ad-label">Label</label
              ><input
                id="ad-label"
                class="input"
                formControlName="label"
                placeholder="e.g. Main warehouse"
              />
            </div>
            <div class="field span-all">
              <label for="ad-line1" class="required">Street and number</label>
              <input id="ad-line1" class="input" formControlName="line1" />
              <app-field-error [control]="addressForm.controls.line1" label="Street" />
            </div>
            <div class="field span-all">
              <label for="ad-line2">Address line 2</label
              ><input id="ad-line2" class="input" formControlName="line2" />
            </div>
            <div class="field">
              <label for="ad-postal">Postal code</label
              ><input id="ad-postal" class="input" formControlName="postalCode" />
            </div>
            <div class="field">
              <label for="ad-city" class="required">City</label>
              <input id="ad-city" class="input" formControlName="city" />
              <app-field-error [control]="addressForm.controls.city" label="City" />
            </div>
            <div class="field">
              <label for="ad-country" class="required">Country (ISO-2)</label>
              <input id="ad-country" class="input" formControlName="countryCode" maxlength="2" />
              <app-field-error [control]="addressForm.controls.countryCode" label="Country" />
            </div>
            <label class="checkbox span-all"
              ><input type="checkbox" formControlName="isDefault" /> Default address for this
              type</label
            >
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="addressOpen.set(false)">
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Add address</button>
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
export class CustomerDetailComponent implements OnInit {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly breadcrumbs = inject(BreadcrumbService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  readonly canWrite = this.auth.hasPermission(Permission.CustomersWrite);
  readonly canSell = this.auth.hasPermission(Permission.SalesWrite);
  readonly Pencil = Pencil;
  readonly Plus = Plus;
  readonly Trash2 = Trash2;
  readonly customer = signal<Customer | null>(null);
  readonly error = signal<string | null>(null);
  readonly editOpen = signal(false);
  readonly addressOpen = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);
  readonly form = customerForm(this.fb);
  readonly addressForm = this.fb.group({
    addressType: ['shipping' as 'shipping' | 'billing'],
    label: [''],
    line1: ['', [Validators.required, Validators.maxLength(200)]],
    line2: [''],
    postalCode: [''],
    city: ['', [Validators.required, Validators.maxLength(120)]],
    countryCode: ['', [Validators.required, Validators.pattern(/^[A-Za-z]{2}$/)]],
    isDefault: [false],
  });

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      const c = await firstValueFrom(this.api.get<Customer>(`/customers/${this.id()}`));
      this.customer.set(c);
      this.breadcrumbs.setCurrentLabel(c.name);
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }

  private async mutate(
    call: () => Promise<Customer>,
    success: string,
    close?: () => void,
  ): Promise<void> {
    this.saving.set(true);
    this.formError.set(null);
    try {
      this.customer.set(await call());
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
    const c = this.customer()!;
    this.form.reset({
      code: c.code,
      name: c.name,
      email: c.email ?? '',
      phone: c.phone ?? '',
      taxId: c.taxId ?? '',
      currency: c.currency,
      paymentTermsDays: c.paymentTermsDays,
      notes: c.notes ?? '',
    });
    this.formError.set(null);
    this.editOpen.set(true);
  }

  saveEdit(): Promise<void> | void {
    if (this.form.invalid) return this.form.markAllAsTouched();
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.patch<Customer>(`/customers/${this.id()}`, customerPayload(this.form)),
        ),
      'Customer saved',
      () => this.editOpen.set(false),
    );
  }

  setStatus(status: string): Promise<void> {
    return this.mutate(
      () => firstValueFrom(this.api.patch<Customer>(`/customers/${this.id()}/status`, { status })),
      'Customer status updated',
    );
  }

  openAddress(): void {
    this.addressForm.reset({ addressType: 'shipping', isDefault: false });
    this.formError.set(null);
    this.addressOpen.set(true);
  }

  saveAddress(): Promise<void> | void {
    if (this.addressForm.invalid) return this.addressForm.markAllAsTouched();
    const v = this.addressForm.getRawValue();
    return this.mutate(
      () =>
        firstValueFrom(
          this.api.post<Customer>(`/customers/${this.id()}/addresses`, {
            addressType: v.addressType,
            label: v.label.trim() || undefined,
            line1: v.line1.trim(),
            line2: v.line2.trim() || undefined,
            postalCode: v.postalCode.trim() || undefined,
            city: v.city.trim(),
            countryCode: v.countryCode.trim().toUpperCase(),
            isDefault: v.isDefault || undefined,
          }),
        ),
      'Address added',
      () => this.addressOpen.set(false),
    );
  }

  async removeAddress(addressId: string): Promise<void> {
    if (
      !(await this.confirm.confirm({
        title: 'Remove address?',
        message: 'The address will be removed.',
        confirmLabel: 'Remove',
        danger: true,
      }))
    )
      return;
    await this.mutate(
      () =>
        firstValueFrom(this.api.delete<Customer>(`/customers/${this.id()}/addresses/${addressId}`)),
      'Address removed',
    );
  }
}
