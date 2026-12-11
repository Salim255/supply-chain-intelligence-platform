/** Cookie names shared by the authentication actors and the guards. */
export const SESSION_COOKIE = 'scip_session';
/**
 * Readable (non-HttpOnly) CSRF cookie. Angular's HttpClient copies it into the
 * X-XSRF-TOKEN header on state-changing requests (double-submit pattern,
 * additionally bound to the server-side session once logged in).
 */
export const CSRF_COOKIE = 'XSRF-TOKEN';
export const CSRF_HEADER = 'x-xsrf-token';
