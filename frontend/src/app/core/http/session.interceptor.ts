import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ToastService } from '../ui/toast.service';

/**
 * - Sends cookies with every API call (same-origin through the dev proxy).
 * - When an authenticated call returns 401, the session expired or was revoked:
 *   clear local state and send the user to the login page.
 */
export const sessionInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const isAuthCall = /\/api\/v1\/auth\/(login|me|csrf)$/.test(req.url);

  return next(req.clone({ withCredentials: true })).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !isAuthCall &&
        auth.isAuthenticated()
      ) {
        auth.markSessionExpired();
        toast.warning('Your session has expired. Please sign in again.');
        const returnUrl = router.url && !router.url.startsWith('/login') ? router.url : undefined;
        void router.navigate(['/login'], { queryParams: returnUrl ? { returnUrl } : {} });
      }
      return throwError(() => error);
    }),
  );
};
