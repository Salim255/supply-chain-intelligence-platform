import { Component, input } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { FieldErrorComponent } from '../../shared/components/form';

const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function warehouseForm(fb: NonNullableFormBuilder) {
  return fb.group({
    code: ['', [Validators.required, Validators.maxLength(32), Validators.pattern(CODE_PATTERN)]],
    name: ['', [Validators.required, Validators.maxLength(200)]],
    addressLine1: ['', Validators.maxLength(200)],
    city: ['', Validators.maxLength(120)],
    postalCode: ['', Validators.maxLength(20)],
    countryCode: ['', Validators.pattern(/^[A-Za-z]{2}$/)],
  });
}

export type WarehouseFormGroup = ReturnType<typeof warehouseForm>;

/** Payload for create/update. The code is omitted when the control is disabled (codes are immutable). */
export function warehousePayload(form: WarehouseFormGroup) {
  const v = form.getRawValue();
  const text = (s: string) => s.trim() || null;
  return {
    ...(form.controls.code.enabled ? { code: v.code.trim() } : {}),
    name: v.name.trim(),
    addressLine1: text(v.addressLine1),
    city: text(v.city),
    postalCode: text(v.postalCode),
    countryCode: text(v.countryCode),
  };
}

@Component({
  selector: 'app-warehouse-form',
  imports: [ReactiveFormsModule, FieldErrorComponent],
  template: `
    <div class="form-grid" [formGroup]="form()">
      <div class="field">
        <label for="wf-code" class="required">Code</label>
        <input id="wf-code" class="input mono" formControlName="code" placeholder="e.g. WH-MAIN" />
        <app-field-error [control]="form().controls.code" label="Code" />
      </div>
      <div class="field">
        <label for="wf-name" class="required">Name</label>
        <input id="wf-name" class="input" formControlName="name" />
        <app-field-error [control]="form().controls.name" label="Name" />
      </div>
      <div class="field span-all">
        <label for="wf-address">Address</label>
        <input id="wf-address" class="input" formControlName="addressLine1" />
      </div>
      <div class="field">
        <label for="wf-city">City</label>
        <input id="wf-city" class="input" formControlName="city" />
      </div>
      <div class="field">
        <label for="wf-postal">Postal code</label>
        <input id="wf-postal" class="input" formControlName="postalCode" />
      </div>
      <div class="field">
        <label for="wf-country">Country (ISO-2)</label>
        <input id="wf-country" class="input" formControlName="countryCode" maxlength="2" />
        <app-field-error [control]="form().controls.countryCode" label="Country" />
      </div>
    </div>
  `,
})
export class WarehouseFormComponent {
  readonly form = input.required<WarehouseFormGroup>();
}
