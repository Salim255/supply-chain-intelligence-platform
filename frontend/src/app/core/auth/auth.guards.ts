import { inject } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
} from '@angular/router';
import { AuthService } from './auth.service';
import { PermissionCode } from './auth.models';

/** Only authenticated users; others are redirected to /login with a return URL. */
export const authGuard: CanActivateFn = async (_route, state: RouterStateSnapshot) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.restore();
  if (user) return true;
  return router.createUrlTree(['/login'], {
    queryParams: state.url && state.url !== '/' ? { returnUrl: state.url } : {},
  });
};

/** Only anonymous users (the login page); authenticated users go to the dashboard. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const user = await auth.restore();
  return user ? router.createUrlTree(['/dashboard']) : true;
};

/**
 * Requires the permission(s) declared in route data `permission`.
 * The backend enforces the same rule; this only avoids showing forbidden pages.
 */
export const permissionGuard: CanActivateFn = async (route: ActivatedRouteSnapshot) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.restore();
  const required = route.data['permission'] as PermissionCode | PermissionCode[] | undefined;
  return auth.hasPermission(required) ? true : router.createUrlTree(['/forbidden']);
};
