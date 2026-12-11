import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ConfirmService } from '../../core/ui/confirm.service';
import { ToastService } from '../../core/ui/toast.service';
import {
  ColumnDirective,
  DataTableComponent,
  PaginationComponent,
} from '../../shared/components/data-table';
import { FieldErrorComponent, FormErrorComponent } from '../../shared/components/form';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { Plus, Search } from '../../shared/icons';
import { ListState } from '../../shared/list-state';

export interface UserRow {
  id: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  accountStatus: 'active' | 'disabled';
  membershipStatus: 'active' | 'inactive';
  roles: string[];
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

interface RoleOption {
  code: string;
  name: string;
  description: string | null;
}

@Component({
  selector: 'app-users',
  imports: [
    ReactiveFormsModule,
    DatePipe,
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
      <app-page-header title="Users" subtitle="Accounts and roles in this organization">
        <button class="btn btn-primary" type="button" (click)="openCreate()">
          <lucide-icon [img]="Plus" [size]="16" /> New user
        </button>
      </app-page-header>

      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search name or email…"
            aria-label="Search users"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by status"
            (change)="list.setFilter('status', $any($event.target).value || undefined)"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          (retry)="list.load()"
          caption="Users"
          emptyTitle="No users match the filters"
        >
          <ng-template appColumn="name" header="Name" let-u>
            <div>
              <strong>{{ u.fullName }}</strong>
            </div>
            <div class="subtle">{{ u.email }}</div>
          </ng-template>
          <ng-template appColumn="roles" header="Roles" let-u>
            @for (r of u.roles; track r) {
              <span class="badge badge-primary role">{{ roleName(r) }}</span>
            }
          </ng-template>
          <ng-template appColumn="status" header="Status" let-u>
            <app-status-badge [status]="u.lockedUntil ? 'locked' : u.accountStatus" />
            @if (u.membershipStatus === 'inactive') {
              <span class="badge">Membership inactive</span>
            }
          </ng-template>
          <ng-template appColumn="lastLogin" header="Last sign-in" let-u>
            <span class="muted">{{
              u.lastLoginAt ? (u.lastLoginAt | date: 'medium') : 'Never'
            }}</span>
          </ng-template>
          <ng-template appColumn="actions" header="" align="right" let-u>
            <div class="row-actions">
              <button class="btn btn-ghost btn-sm" type="button" (click)="openRoles(u)">
                Roles
              </button>
              <button class="btn btn-ghost btn-sm" type="button" (click)="openReset(u)">
                Reset password
              </button>
              @if (u.id !== me()) {
                @if (u.accountStatus === 'active') {
                  <button
                    class="btn btn-ghost btn-sm danger"
                    type="button"
                    (click)="setStatus(u, 'disabled')"
                  >
                    Disable
                  </button>
                } @else {
                  <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    (click)="setStatus(u, 'active')"
                  >
                    Activate
                  </button>
                }
              }
            </div>
          </ng-template>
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

    @if (mode() === 'create') {
      <app-modal title="New user" (closed)="close()">
        <form [formGroup]="createForm" (ngSubmit)="create()">
          <app-form-error [error]="formError()" />
          <div class="form-grid">
            <div class="field span-all">
              <label for="u-email" class="required">Email</label>
              <input id="u-email" class="input" type="email" formControlName="email" />
              <app-field-error [control]="createForm.controls.email" label="Email" />
            </div>
            <div class="field">
              <label for="u-name" class="required">Full name</label>
              <input id="u-name" class="input" formControlName="fullName" />
              <app-field-error [control]="createForm.controls.fullName" label="Full name" />
            </div>
            <div class="field">
              <label for="u-title">Job title</label>
              <input id="u-title" class="input" formControlName="jobTitle" />
            </div>
            <div class="field span-all">
              <label for="u-password">Initial password</label>
              <input
                id="u-password"
                class="input"
                type="password"
                autocomplete="new-password"
                formControlName="password"
              />
              <span class="field-hint"
                >Required for new accounts (12+ characters, letters and digits). Leave empty to add
                an existing account.</span
              >
            </div>
            <fieldset class="field span-all roles-fieldset">
              <legend class="field-label required">Roles</legend>
              @for (role of roles(); track role.code) {
                <label class="checkbox"
                  ><input
                    type="checkbox"
                    [checked]="selectedRoles().has(role.code)"
                    (change)="toggleRole(role.code)"
                  />
                  {{ role.name }}</label
                >
              }
            </fieldset>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="close()">Cancel</button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">Create user</button>
          </div>
        </form>
      </app-modal>
    }

    @if (mode() === 'roles' && selected(); as u) {
      <app-modal [title]="'Roles · ' + u.fullName" (closed)="close()">
        <app-form-error [error]="formError()" />
        <fieldset class="field roles-fieldset">
          <legend class="sr-only">Roles</legend>
          @for (role of roles(); track role.code) {
            <label class="checkbox">
              <input
                type="checkbox"
                [checked]="selectedRoles().has(role.code)"
                (change)="toggleRole(role.code)"
              />
              <span
                ><strong>{{ role.name }}</strong>
                <span class="subtle">— {{ role.description }}</span></span
              >
            </label>
          }
        </fieldset>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" (click)="close()">Cancel</button>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="saving() || !selectedRoles().size"
            (click)="saveRoles(u)"
          >
            Save roles
          </button>
        </div>
      </app-modal>
    }

    @if (mode() === 'reset' && selected(); as u) {
      <app-modal [title]="'Reset password · ' + u.fullName" (closed)="close()">
        <form [formGroup]="resetForm" (ngSubmit)="resetPassword(u)">
          <app-form-error [error]="formError()" />
          <div class="field">
            <label for="r-password" class="required">New password</label>
            <input
              id="r-password"
              class="input"
              type="password"
              autocomplete="new-password"
              formControlName="newPassword"
            />
            <app-field-error [control]="resetForm.controls.newPassword" label="Password" />
            <span class="field-hint">All of this user's sessions will be signed out.</span>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary" (click)="close()">Cancel</button>
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              Set password
            </button>
          </div>
        </form>
      </app-modal>
    }
  `,
  styles: `
    .role {
      margin: 0 var(--space-1) var(--space-1) 0;
    }
    .row-actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-1);
      flex-wrap: wrap;
    }
    .danger {
      color: var(--color-danger);
    }
    .roles-fieldset {
      border: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
  `,
})
export class UsersComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);

  readonly Plus = Plus;
  readonly Search = Search;
  readonly list = new ListState<UserRow, { status?: string }>(
    (q) => this.api.get<Page<UserRow>>('/users', q),
    {},
  );
  readonly roles = signal<RoleOption[]>([]);
  readonly mode = signal<'create' | 'roles' | 'reset' | null>(null);
  readonly selected = signal<UserRow | null>(null);
  readonly selectedRoles = signal(new Set<string>());
  readonly saving = signal(false);
  readonly formError = signal<ApiError | null>(null);
  readonly me = () => this.auth.currentUser()?.user.id;

  readonly createForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    fullName: ['', [Validators.required, Validators.maxLength(200)]],
    jobTitle: [''],
    password: [''],
  });
  readonly resetForm = this.fb.group({
    newPassword: ['', [Validators.required, Validators.minLength(12)]],
  });

  async ngOnInit(): Promise<void> {
    this.list.load();
    if (this.auth.hasPermission('roles.read')) {
      this.roles.set(await firstValueFrom(this.api.get<RoleOption[]>('/roles')));
    }
  }

  roleName(code: string): string {
    return this.roles().find((r) => r.code === code)?.name ?? code;
  }

  toggleRole(code: string): void {
    const next = new Set(this.selectedRoles());
    if (next.has(code)) next.delete(code);
    else next.add(code);
    this.selectedRoles.set(next);
  }

  openCreate(): void {
    this.createForm.reset();
    this.selectedRoles.set(new Set(['read_only_analyst']));
    this.formError.set(null);
    this.mode.set('create');
  }

  openRoles(user: UserRow): void {
    this.selected.set(user);
    this.selectedRoles.set(new Set(user.roles));
    this.formError.set(null);
    this.mode.set('roles');
  }

  openReset(user: UserRow): void {
    this.selected.set(user);
    this.resetForm.reset();
    this.formError.set(null);
    this.mode.set('reset');
  }

  close(): void {
    this.mode.set(null);
    this.selected.set(null);
  }

  private async run(action: () => Promise<unknown>, success: string): Promise<void> {
    this.saving.set(true);
    this.formError.set(null);
    try {
      await action();
      this.toast.success(success);
      this.close();
      this.list.load();
    } catch (e) {
      this.formError.set(ApiError.from(e));
    } finally {
      this.saving.set(false);
    }
  }

  async create(): Promise<void> {
    if (this.createForm.invalid) return this.createForm.markAllAsTouched();
    const v = this.createForm.getRawValue();
    await this.run(
      () =>
        firstValueFrom(
          this.api.post('/users', {
            email: v.email.trim(),
            fullName: v.fullName.trim(),
            jobTitle: v.jobTitle.trim() || undefined,
            password: v.password || undefined,
            roleCodes: [...this.selectedRoles()],
          }),
        ),
      `User ${v.email} created`,
    );
  }

  async saveRoles(user: UserRow): Promise<void> {
    await this.run(
      () =>
        firstValueFrom(
          this.api.put(`/users/${user.id}/roles`, { roleCodes: [...this.selectedRoles()] }),
        ),
      'Roles updated',
    );
  }

  async resetPassword(user: UserRow): Promise<void> {
    if (this.resetForm.invalid) return this.resetForm.markAllAsTouched();
    await this.run(
      () =>
        firstValueFrom(
          this.api.post(`/users/${user.id}/reset-password`, this.resetForm.getRawValue()),
        ),
      'Password reset; the user was signed out everywhere',
    );
  }

  async setStatus(user: UserRow, status: 'active' | 'disabled'): Promise<void> {
    const ok = await this.confirm.confirm({
      title: status === 'disabled' ? 'Disable account?' : 'Activate account?',
      message:
        status === 'disabled'
          ? `${user.fullName} will be signed out and will not be able to sign in.`
          : `${user.fullName} will be able to sign in again.`,
      confirmLabel: status === 'disabled' ? 'Disable' : 'Activate',
      danger: status === 'disabled',
    });
    if (!ok) return;
    try {
      await firstValueFrom(this.api.patch(`/users/${user.id}/status`, { status }));
      this.toast.success(status === 'disabled' ? 'Account disabled' : 'Account activated');
      this.list.load();
    } catch (e) {
      this.toast.error(ApiError.from(e).message);
    }
  }
}
