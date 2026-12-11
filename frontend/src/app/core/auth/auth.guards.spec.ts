import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { authGuard, guestGuard, permissionGuard } from './auth.guards';

const user = {
  user: {
    id: 'u1',
    email: 'a@b.test',
    fullName: 'A',
    jobTitle: null,
    phone: null,
    lastLoginAt: null,
  },
  organizations: [],
  activeOrganization: { id: 'o1', code: 'O', name: 'Org', baseCurrency: 'EUR', isSynthetic: false },
  permissions: ['inventory.read'],
  preferences: { theme: 'system', pageSize: 25 },
  session: { expiresAt: new Date().toISOString(), remember: false },
};

describe('route guards', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const state = (url: string) => ({ url }) as RouterStateSnapshot;
  const route = (data: Record<string, unknown> = {}) =>
    ({ data }) as unknown as ActivatedRouteSnapshot;
  const run = (guard: typeof authGuard, r = route(), s = state('/inventory')) =>
    TestBed.runInInjectionContext(() => guard(r, s)) as Promise<boolean | UrlTree>;

  it('authGuard redirects anonymous users to /login with a return URL', async () => {
    const result = run(authGuard);
    http.expectOne('/api/v1/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    const tree = (await result) as UrlTree;
    expect(tree.toString()).toBe('/login?returnUrl=%2Finventory');
  });

  it('authGuard restores the session from /auth/me and allows navigation', async () => {
    const result = run(authGuard);
    http.expectOne('/api/v1/auth/me').flush(user);
    expect(await result).toBeTrue();
  });

  it('guestGuard sends authenticated users to the dashboard', async () => {
    const result = run(guestGuard);
    http.expectOne('/api/v1/auth/me').flush(user);
    expect(((await result) as UrlTree).toString()).toBe('/dashboard');
  });

  it('permissionGuard allows granted permissions and blocks missing ones', async () => {
    const allowed = run(permissionGuard, route({ permission: 'inventory.read' }));
    http.expectOne('/api/v1/auth/me').flush(user);
    expect(await allowed).toBeTrue();
    const denied = (await run(
      permissionGuard,
      route({ permission: 'inventory.adjust' }),
    )) as UrlTree;
    expect(denied.toString()).toBe('/forbidden');
  });
});
