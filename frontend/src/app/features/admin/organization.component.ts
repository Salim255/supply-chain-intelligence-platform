import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';
import { FieldErrorComponent, FormErrorComponent } from '../../shared/components/form';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';

interface OrganizationView {
  id: string;
  code: string;
  name: string;
  baseCurrency: string;
  status: string;
  isSynthetic: boolean;
  createdAt: string;
}

@Component({
  selector: 'app-organization',
  imports: [
    ReactiveFormsModule,
    DatePipe,
    PageHeaderComponent,
    StatusBadgeComponent,
    FieldErrorComponent,
    FormErrorComponent,
  ],
  template: `
    <div class="page">
      <app-page-header title="Organization" subtitle="Settings of the active organization" />
      @if (org(); as o) {
        <div class="grid-2">
          <section class="card">
            <div class="card-header">
              <h2>Details</h2>
              <app-status-badge [status]="o.status" />
            </div>
            <div class="card-body">
              <dl class="details">
                <div>
                  <dt>Code</dt>
                  <dd class="mono">{{ o.code }}</dd>
                </div>
                <div>
                  <dt>Base currency</dt>
                  <dd>{{ o.baseCurrency }}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{{ o.createdAt | date: 'mediumDate' }}</dd>
                </div>
                <div>
                  <dt>Data</dt>
                  <dd>{{ o.isSynthetic ? 'Synthetic demonstration data' : 'Operational' }}</dd>
                </div>
              </dl>
            </div>
          </section>
          <section class="card">
            <div class="card-header"><h2>Edit</h2></div>
            <form class="card-body" [formGroup]="form" (ngSubmit)="save()">
              <app-form-error [error]="error()" />
              <div class="field">
                <label for="org-name" class="required">Name</label>
                <input id="org-name" class="input" formControlName="name" />
                <app-field-error [control]="form.controls.name" label="Name" />
              </div>
              <div class="form-actions">
                <button class="btn btn-primary" type="submit" [disabled]="saving()">Save</button>
              </div>
            </form>
          </section>
        </div>
      }
    </div>
  `,
})
export class OrganizationComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);
  readonly org = signal<OrganizationView | null>(null);
  readonly saving = signal(false);
  readonly error = signal<ApiError | null>(null);
  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(200)]],
  });

  async ngOnInit(): Promise<void> {
    const org = await firstValueFrom(this.api.get<OrganizationView>('/organizations/current'));
    this.org.set(org);
    this.form.reset({ name: org.name });
  }

  async save(): Promise<void> {
    if (this.form.invalid) return this.form.markAllAsTouched();
    this.saving.set(true);
    this.error.set(null);
    try {
      this.org.set(
        await firstValueFrom(
          this.api.patch<OrganizationView>('/organizations/current', this.form.getRawValue()),
        ),
      );
      await this.auth.refresh();
      this.toast.success('Organization updated');
    } catch (e) {
      this.error.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }
}
