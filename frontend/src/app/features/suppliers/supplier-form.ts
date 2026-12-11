import { Component, input } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FieldErrorComponent } from '../../shared/components/form';

/** Reactive form definition shared by the create and edit supplier dialogs. */
export function supplierForm(fb: NonNullableFormBuilder) {
  return fb.group({
    code: [
      '',
      [
        Validators.required,
        Validators.maxLength(32),
        Validators.pattern(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
      ],
    ],
    name: ['', [Validators.required, Validators.maxLength(200)]],
    email: ['', [Validators.email, Validators.maxLength(254)]],
    phone: ['', Validators.maxLength(40)],
    website: ['', Validators.maxLength(200)],
    addressLine1: ['', Validators.maxLength(200)],
    city: ['', Validators.maxLength(120)],
    countryCode: ['', Validators.pattern(/^[A-Za-z]{2}$/)],
    currency: ['EUR', [Validators.required, Validators.pattern(/^[A-Za-z]{3}$/)]],
    paymentTermsDays: [30, [Validators.required, Validators.min(0), Validators.max(365)]],
    notes: [''],
  });
}

export type SupplierFormGroup = ReturnType<typeof supplierForm>;

export function supplierPayload(form: SupplierFormGroup) {
  const v = form.getRawValue();
  const text = (s: string) => s.trim() || null;
  return {
    code: v.code.trim(),
    name: v.name.trim(),
    email: text(v.email),
    phone: text(v.phone),
    website: text(v.website),
    addressLine1: text(v.addressLine1),
    city: text(v.city),
    countryCode: text(v.countryCode),
    currency: v.currency.trim().toUpperCase(),
    paymentTermsDays: Number(v.paymentTermsDays),
    notes: text(v.notes),
  };
}

@Component({
  selector: 'app-supplier-form',
  imports: [ReactiveFormsModule, FieldErrorComponent],
  template: `
    <div class="form-grid" [formGroup]="$any(form())">
      <div class="field">
        <label for="sf-code" class="required">Code</label>
        <input id="sf-code" class="input mono" formControlName="code" placeholder="e.g. ACME" />
        <app-field-error [control]="form().controls.code" label="Code" />
      </div>
      <div class="field">
        <label for="sf-name" class="required">Name</label>
        <input id="sf-name" class="input" formControlName="name" />
        <app-field-error [control]="form().controls.name" label="Name" />
      </div>
      <div class="field">
        <label for="sf-email">Email</label>
        <input id="sf-email" class="input" type="email" formControlName="email" />
        <app-field-error [control]="form().controls.email" label="Email" />
      </div>
      <div class="field">
        <label for="sf-phone">Phone</label>
        <input id="sf-phone" class="input" formControlName="phone" />
      </div>
      <div class="field span-all">
        <label for="sf-address">Address</label>
        <input id="sf-address" class="input" formControlName="addressLine1" />
      </div>
      <div class="field">
        <label for="sf-city">City</label>
        <input id="sf-city" class="input" formControlName="city" />
      </div>
      <div class="field">
        <label for="sf-country">Country (ISO-2)</label>
        <input id="sf-country" class="input" formControlName="countryCode" maxlength="2" />
        <app-field-error [control]="form().controls.countryCode" label="Country" />
      </div>
      <div class="field">
        <label for="sf-currency" class="required">Currency</label>
        <input id="sf-currency" class="input" formControlName="currency" maxlength="3" />
        <app-field-error [control]="form().controls.currency" label="Currency" />
      </div>
      <div class="field">
        <label for="sf-terms" class="required">Payment terms (days)</label>
        <input
          id="sf-terms"
          class="input input-number"
          type="number"
          formControlName="paymentTermsDays"
        />
        <app-field-error [control]="form().controls.paymentTermsDays" label="Payment terms" />
      </div>
      <div class="field span-all">
        <label for="sf-notes">Notes</label>
        <textarea id="sf-notes" class="textarea" formControlName="notes"></textarea>
      </div>
    </div>
  `,
})
export class SupplierFormComponent {
  readonly form = input.required<SupplierFormGroup>();
}
