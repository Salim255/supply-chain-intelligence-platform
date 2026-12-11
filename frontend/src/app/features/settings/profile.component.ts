import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { ThemePreference } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/ui/theme.service';
import { ToastService } from '../../core/ui/toast.service';
import { FieldErrorComponent, FormErrorComponent } from '../../shared/components/form';
import { PageHeaderComponent } from '../../shared/components/page';

interface ProfileView {
  email: string;
  fullName: string;
  jobTitle: string | null;
  phone: string | null;
  passwordChangedAt: string;
  preferences: { theme: ThemePreference; pageSize: number; defaultOrganizationId: string | null };
}

@Component({
  selector: 'app-profile',
  imports: [ReactiveFormsModule, PageHeaderComponent, FieldErrorComponent, FormErrorComponent],
  template: `
    <div class="page">
      <app-page-header title="Profile & security" [subtitle]="profile()?.email" />
      <div class="grid-2">
        <section class="card">
          <div class="card-header"><h2>Profile</h2></div>
          <form class="card-body" [formGroup]="profileForm" (ngSubmit)="saveProfile()">
            <app-form-error [error]="profileError()" />
            <div class="form-grid">
              <div class="field span-all">
                <label for="fullName" class="required">Full name</label>
                <input id="fullName" class="input" formControlName="fullName" />
                <app-field-error [control]="profileForm.controls.fullName" label="Full name" />
              </div>
              <div class="field">
                <label for="jobTitle">Job title</label>
                <input id="jobTitle" class="input" formControlName="jobTitle" />
              </div>
              <div class="field">
                <label for="phone">Phone</label>
                <input id="phone" class="input" formControlName="phone" />
              </div>
              <div class="field">
                <label for="theme">Theme</label>
                <select id="theme" class="select" formControlName="theme">
                  <option value="system">Follow system</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </div>
            </div>
            <div class="form-actions">
              <button class="btn btn-primary" type="submit" [disabled]="savingProfile()">
                Save profile
              </button>
            </div>
          </form>
        </section>

        <section class="card">
          <div class="card-header"><h2>Change password</h2></div>
          <form class="card-body" [formGroup]="passwordForm" (ngSubmit)="changePassword()">
            <p class="field-hint">
              At least 12 characters with letters and digits. Your other signed-in devices will be
              signed out.
            </p>
            <app-form-error [error]="passwordError()" />
            <div class="form-grid">
              <div class="field span-all">
                <label for="currentPassword" class="required">Current password</label>
                <input
                  id="currentPassword"
                  class="input"
                  type="password"
                  autocomplete="current-password"
                  formControlName="currentPassword"
                />
                <app-field-error
                  [control]="passwordForm.controls.currentPassword"
                  label="Current password"
                />
              </div>
              <div class="field">
                <label for="newPassword" class="required">New password</label>
                <input
                  id="newPassword"
                  class="input"
                  type="password"
                  autocomplete="new-password"
                  formControlName="newPassword"
                />
                <app-field-error
                  [control]="passwordForm.controls.newPassword"
                  label="New password"
                />
              </div>
              <div class="field">
                <label for="confirmPassword" class="required">Confirm new password</label>
                <input
                  id="confirmPassword"
                  class="input"
                  type="password"
                  autocomplete="new-password"
                  formControlName="confirmPassword"
                />
                @if (passwordForm.touched && mismatch()) {
                  <span class="field-error">The passwords do not match.</span>
                }
              </div>
            </div>
            <div class="form-actions">
              <button class="btn btn-primary" type="submit" [disabled]="savingPassword()">
                Change password
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  `,
})
export class ProfileComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly toast = inject(ToastService);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly profile = signal<ProfileView | null>(null);
  readonly savingProfile = signal(false);
  readonly savingPassword = signal(false);
  readonly profileError = signal<ApiError | null>(null);
  readonly passwordError = signal<ApiError | null>(null);

  readonly profileForm = this.fb.group({
    fullName: ['', [Validators.required, Validators.maxLength(200)]],
    jobTitle: ['', Validators.maxLength(120)],
    phone: ['', Validators.maxLength(40)],
    theme: ['system' as ThemePreference],
  });

  readonly passwordForm = this.fb.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(128)]],
    confirmPassword: ['', Validators.required],
  });

  async ngOnInit(): Promise<void> {
    const p = await firstValueFrom(this.api.get<ProfileView>('/profile'));
    this.profile.set(p);
    this.profileForm.reset({
      fullName: p.fullName,
      jobTitle: p.jobTitle ?? '',
      phone: p.phone ?? '',
      theme: p.preferences.theme,
    });
  }

  mismatch(): boolean {
    const v = this.passwordForm.getRawValue();
    return !!v.confirmPassword && v.newPassword !== v.confirmPassword;
  }

  async saveProfile(): Promise<void> {
    if (this.profileForm.invalid) return this.profileForm.markAllAsTouched();
    this.savingProfile.set(true);
    this.profileError.set(null);
    const { theme, ...profile } = this.profileForm.getRawValue();
    try {
      await firstValueFrom(this.api.patch('/profile', profile));
      await firstValueFrom(this.api.patch('/profile/preferences', { theme }));
      this.theme.set(theme);
      await this.auth.refresh();
      this.toast.success('Profile saved');
    } catch (e) {
      this.profileError.set(ApiError.from(e));
    } finally {
      this.savingProfile.set(false);
    }
  }

  async changePassword(): Promise<void> {
    if (this.passwordForm.invalid || this.mismatch()) return this.passwordForm.markAllAsTouched();
    this.savingPassword.set(true);
    this.passwordError.set(null);
    const v = this.passwordForm.getRawValue();
    try {
      await this.auth.changePassword(v.currentPassword, v.newPassword);
      this.passwordForm.reset();
      this.toast.success('Password changed. Other sessions were signed out.');
    } catch (e) {
      this.passwordError.set(ApiError.from(e));
    } finally {
      this.savingPassword.set(false);
    }
  }
}
