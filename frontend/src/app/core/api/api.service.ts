import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

export const API_BASE = '/api/v1';

/** Standard paginated response returned by every list endpoint. */
export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Normalised API error (mirrors the backend's error response body). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  /** Field-level validation messages, if the backend returned any. */
  get validationErrors(): string[] {
    const errors = (this.details as { errors?: unknown } | undefined)?.errors;
    return Array.isArray(errors) ? errors.map(String) : [];
  }

  static from(error: unknown): ApiError {
    if (error instanceof ApiError) return error;
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { error?: string; message?: string; details?: unknown } | null;
      if (error.status === 0) {
        return new ApiError(
          0,
          'NETWORK_ERROR',
          'The server could not be reached. Check that the API is running.',
        );
      }
      return new ApiError(
        error.status,
        body?.error ?? 'HTTP_ERROR',
        body?.message ?? error.statusText ?? 'Request failed',
        body?.details,
      );
    }
    return new ApiError(-1, 'UNKNOWN', error instanceof Error ? error.message : 'Unexpected error');
  }
}

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

function toParams(query?: QueryParams): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '')
      params = params.set(key, String(value));
  }
  return params;
}

/** Thin typed wrapper around HttpClient. Cookies and the XSRF header are handled by Angular. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  get<T>(path: string, query?: QueryParams): Observable<T> {
    return this.http
      .get<T>(`${API_BASE}${path}`, { params: toParams(query) })
      .pipe(catchError(rethrow));
  }

  post<T>(path: string, body: unknown = {}): Observable<T> {
    return this.http.post<T>(`${API_BASE}${path}`, body).pipe(catchError(rethrow));
  }

  patch<T>(path: string, body: unknown = {}): Observable<T> {
    return this.http.patch<T>(`${API_BASE}${path}`, body).pipe(catchError(rethrow));
  }

  put<T>(path: string, body: unknown = {}): Observable<T> {
    return this.http.put<T>(`${API_BASE}${path}`, body).pipe(catchError(rethrow));
  }

  delete<T>(path: string): Observable<T> {
    return this.http.delete<T>(`${API_BASE}${path}`).pipe(catchError(rethrow));
  }
}

function rethrow(error: unknown): Observable<never> {
  return throwError(() => ApiError.from(error));
}
