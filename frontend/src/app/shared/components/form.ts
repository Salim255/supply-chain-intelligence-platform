import { Component, input } from '@angular/core';
import { AbstractControl, ValidationErrors } from '@angular/forms';
import { ApiError } from '../../core/api/api.service';

export function describeErrors(
  errors: ValidationErrors | null | undefined,
  label = 'This field',
): string | null {
  if (!errors) return null;
  if (errors['required']) return `${label} is required.`;
  if (errors['email']) return 'Enter a valid email address.';
  if (errors['minlength'])
    return `${label} must be at least ${errors['minlength'].requiredLength} characters.`;
  if (errors['maxlength'])
    return `${label} must be at most ${errors['maxlength'].requiredLength} characters.`;
  if (errors['min']) return `${label} must be at least ${errors['min'].min}.`;
  if (errors['max']) return `${label} must be at most ${errors['max'].max}.`;
  if (errors['pattern']) return `${label} has an invalid format.`;
  if (errors['integer']) return `${label} must be a whole number.`;
  if (errors['mismatch']) return 'The values do not match.';
  const first = Object.values(errors)[0];
  return typeof first === 'string' ? first : `${label} is invalid.`;
}

/** Shows the first validation message of a control once it has been touched. */
@Component({
  selector: 'app-field-error',
  template: `
    @if (control()?.touched && control()?.invalid) {
      <span class="field-error" role="alert">{{ message() }}</span>
    }
  `,
})
export class FieldErrorComponent {
  readonly control = input<AbstractControl | null>(null);
  readonly label = input('This field');
  message(): string | null {
    return describeErrors(this.control()?.errors, this.label());
  }
}

/** Server-side error summary for forms (business rule / validation messages from the API). */
@Component({
  selector: 'app-form-error',
  template: `
    @if (error(); as e) {
      <div class="alert alert-danger" role="alert" data-testid="form-error">
        <div>
          <div>{{ e.message }}</div>
          @if (e.validationErrors.length) {
            <ul>
              @for (m of e.validationErrors; track m) {
                <li>{{ m }}</li>
              }
            </ul>
          }
        </div>
      </div>
    }
  `,
  styles: `
    ul {
      margin: var(--space-1) 0 0;
      padding-left: var(--space-5);
    }
  `,
})
export class FormErrorComponent {
  readonly error = input<ApiError | null>(null);
}

/** Validator: integer values only (quantities are whole units in V0.1). */
export function integerValidator(control: AbstractControl): ValidationErrors | null {
  const v = control.value;
  if (v === null || v === undefined || v === '') return null;
  return Number.isInteger(Number(v)) ? null : { integer: true };
}

/** Validator: decimal money string with up to 4 fraction digits. */
export function moneyValidator(control: AbstractControl): ValidationErrors | null {
  const v = control.value;
  if (v === null || v === undefined || v === '') return null;
  return /^\d{1,14}(\.\d{1,4})?$/.test(String(v).trim())
    ? null
    : { money: 'Enter an amount with at most 4 decimal places (e.g. 50 or 12.5).' };
}
