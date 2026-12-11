import { computed, DestroyRef, inject, signal } from '@angular/core';
import { Observable, Subject, Subscription, debounceTime } from 'rxjs';
import { ApiError, Page, QueryParams } from '../core/api/api.service';

/**
 * Paginated list state for table pages: query (page, search, filters),
 * loading/error flags and the last page of results. Must be created in an
 * injection context (a component field initialiser).
 */
export class ListState<T, F extends QueryParams = QueryParams> {
  readonly page = signal(1);
  readonly pageSize = signal(25);
  readonly search = signal('');
  readonly filters = signal<F>({} as F);
  readonly result = signal<Page<T> | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly items = computed(() => this.result()?.items ?? []);

  private readonly searchInput = new Subject<string>();
  private inflight?: Subscription;

  constructor(
    private readonly fetch: (params: QueryParams) => Observable<Page<T>>,
    initialFilters: F,
  ) {
    this.filters.set(initialFilters);
    const destroyRef = inject(DestroyRef);
    const sub = this.searchInput.pipe(debounceTime(300)).subscribe((term) => {
      this.search.set(term);
      this.page.set(1);
      this.load();
    });
    destroyRef.onDestroy(() => {
      sub.unsubscribe();
      this.inflight?.unsubscribe();
    });
  }

  load(): void {
    this.inflight?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.inflight = this.fetch({
      page: this.page(),
      pageSize: this.pageSize(),
      search: this.search() || undefined,
      ...this.filters(),
    }).subscribe({
      next: (page) => {
        this.result.set(page);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(ApiError.from(err).message);
        this.loading.set(false);
      },
    });
  }

  onSearch(term: string): void {
    this.searchInput.next(term.trim());
  }

  setFilter<K extends keyof F>(key: K, value: F[K]): void {
    this.filters.update((f) => ({ ...f, [key]: value }));
    this.page.set(1);
    this.load();
  }

  goTo(page: number): void {
    this.page.set(page);
    this.load();
  }
}
