import { Injectable, inject, signal } from '@angular/core';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

export interface Breadcrumb {
  label: string;
  url: string | null;
}

/**
 * Breadcrumbs from route data `breadcrumb`. Detail pages replace the last
 * crumb with a record label (e.g. a PO number) via setCurrentLabel().
 */
@Injectable({ providedIn: 'root' })
export class BreadcrumbService {
  private readonly router = inject(Router);
  readonly crumbs = signal<Breadcrumb[]>([]);

  constructor() {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => this.rebuild());
  }

  setCurrentLabel(label: string): void {
    this.crumbs.update((list) =>
      list.length ? [...list.slice(0, -1), { ...list[list.length - 1], label }] : list,
    );
  }

  private rebuild(): void {
    const crumbs: Breadcrumb[] = [];
    let route: ActivatedRouteSnapshot | null = this.router.routerState.snapshot.root;
    let url = '';
    while (route) {
      const segment = route.url.map((s) => s.path).join('/');
      if (segment) url += `/${segment}`;
      const label = route.routeConfig?.data?.['breadcrumb'] as string | undefined;
      const parentLabel = route.routeConfig?.data?.['parentCrumb'] as
        { label: string; url: string } | undefined;
      if (parentLabel && !crumbs.some((c) => c.url === parentLabel.url)) {
        crumbs.push({ label: parentLabel.label, url: parentLabel.url });
      }
      if (label && route.routeConfig?.path !== '') crumbs.push({ label, url });
      route = route.firstChild;
    }
    if (crumbs.length) crumbs[crumbs.length - 1] = { ...crumbs[crumbs.length - 1], url: null };
    this.crumbs.set(crumbs);
  }
}
