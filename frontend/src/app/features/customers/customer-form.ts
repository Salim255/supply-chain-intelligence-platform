import { Component, input } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FieldErrorComponent } from '../../shared/components/form';

export function customerForm(fb: NonNullableFormBuilder) {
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
    taxId: ['', Validators.maxLength(40)],
    currency: ['EUR', [Validators.required, Validators.pattern(/^[A-Za-z]{3}$/)]],
    paymentTermsDays: [30, [Validators.required, Validators.min(0), Validators.max(365)]],
    notes: [''],
  });
}

export type CustomerFormGroup = ReturnType<typeof customerForm>;

export function customerPayload(form: CustomerFormGroup) {
  const v = form.getRawValue();
  const text = (s: string) => s.trim() || null;
  return {
    code: v.code.trim(),
    name: v.name.trim(),
    email: text(v.email),
    phone: text(v.phone),
    taxId: text(v.taxId),
    currency: v.currency.trim().toUpperCase(),
    paymentTermsDays: Number(v.paymentTermsDays),
    notes: text(v.notes),
  };
}

@Component({
  selector: 'app-customer-form',
  imports: [ReactiveFormsModule, FieldErrorComponent],
  template: `
    <div class="form-grid" [formGroup]="form()">
      <div class="field">
        <label for="cf-code" class="required">Code</label>
        <input
          id="cf-code"
          class="input mono"
          formControlName="code"
          placeholder="e.g. NORTHWIND"
        />
        <app-field-error [control]="form().controls.code" label="Code" />
      </div>
      <div class="field">
        <label for="cf-name" class="required">Name</label>
        <input id="cf-name" class="input" formControlName="name" />
        <app-field-error [control]="form().controls.name" label="Name" />
      </div>
      <div class="field">
        <label for="cf-email">Email</label>
        <input id="cf-email" class="input" type="email" formControlName="email" />
        <app-field-error [control]="form().controls.email" label="Email" />
      </div>
      <div class="field">
        <label for="cf-phone">Phone</label>
        <input id="cf-phone" class="input" formControlName="phone" />
      </div>
      <div class="field">
        <label for="cf-tax">Tax / VAT number</label>
        <input id="cf-tax" class="input" formControlName="taxId" />
      </div>
      <div class="field">
        <label for="cf-currency" class="required">Currency</label>
        <input id="cf-currency" class="input" formControlName="currency" maxlength="3" />
        <app-field-error [control]="form().controls.currency" label="Currency" />
      </div>
      <div class="field">
        <label for="cf-terms" class="required">Payment terms (days)</label>
        <input
          id="cf-terms"
          class="input input-number"
          type="number"
          formControlName="paymentTermsDays"
        />
        <app-field-error [control]="form().controls.paymentTermsDays" label="Payment terms" />
      </div>
      <div class="field span-all">
        <label for="cf-notes">Notes</label>
        <textarea id="cf-notes" class="textarea" formControlName="notes"></textarea>
      </div>
    </div>
  `,
})
export class CustomerFormComponent {
  readonly form = input.required<CustomerFormGroup>();
}
