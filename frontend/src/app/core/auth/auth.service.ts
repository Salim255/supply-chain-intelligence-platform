import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../api/api.service';
import { CurrentUser, PermissionCode } from './auth.models';

/**
 * Authenticated-user state. The session itself lives in an HttpOnly cookie
 * that JavaScript cannot read; this service only mirrors what the backend
 * reports from GET /auth/me. Nothing is persisted in localStorage.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);

  /** undefined = not yet checked, null = anonymous. */
  private readonly state = signal<CurrentUser | null | undefined>(undefined);

  readonly currentUser = this.state.asReadonly();
  readonly isAuthenticated = computed(() => !!this.state());
  readonly activeOrganization = computed(() => this.state()?.activeOrganization ?? null);
  readonly organizations = computed(() => this.state()?.organizations ?? []);
  readonly permissions = computed(() => new Set(this.state()?.permissions ?? []));

  private restoring?: Promise<CurrentUser | null>;

  /** Restore the session after a page refresh (called once by the route guards). */
  restore(): Promise<CurrentUser | null> {
    if (this.state() !== undefined) return Promise.resolve(this.state() ?? null);
    this.restoring ??= firstValueFrom(this.api.get<CurrentUser>('/auth/me'))
      .then((user) => {
        this.state.set(user);
        return user;
      })
      .catch((error: unknown) => {
        const status = ApiError.from(error).status;
        // 401 = no/expired session. Any other failure also leaves the user anonymous.
        if (status !== 401) console.warn('Session restore failed', error);
        this.state.set(null);
        return null;
      })
      .finally(() => (this.restoring = undefined));
    return this.restoring;
  }

  async login(email: string, password: string, remember: boolean): Promise<CurrentUser> {
    // Obtain the anonymous CSRF cookie first; Angular copies it into X-XSRF-TOKEN.
    await firstValueFrom(this.api.get('/auth/csrf'));
    const user = await firstValueFrom(
      this.api.post<CurrentUser>('/auth/login', { email, password, remember }),
    );
    this.state.set(user);
    return user;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.api.post('/auth/logout'));
    } finally {
      this.state.set(null);
    }
  }

  async refresh(): Promise<void> {
    const user = await firstValueFrom(this.api.get<CurrentUser>('/auth/me'));
    this.state.set(user);
  }

  async switchOrganization(organizationId: string): Promise<void> {
    const user = await firstValueFrom(
      this.api.post<CurrentUser>('/auth/switch-organization', { organizationId }),
    );
    this.state.set(user);
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await firstValueFrom(this.api.post('/auth/change-password', { currentPassword, newPassword }));
  }

  /** Called by the HTTP interceptor when the server reports the session is gone. */
  markSessionExpired(): void {
    this.state.set(null);
  }

  hasPermission(permission: PermissionCode | PermissionCode[] | undefined | null): boolean {
    if (!permission) return true;
    const list = Array.isArray(permission) ? permission : [permission];
    const granted = this.permissions();
    return list.every((p) => granted.has(p));
  }
}
