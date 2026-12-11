import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Subject, debounceTime, switchMap, of, catchError } from 'rxjs';
import { ApiService, Page } from '../../core/api/api.service';
import { Variant } from '../../core/api/models';

/**
 * Accessible SKU combobox: type to search active SKUs (code, name or product),
 * navigate with arrow keys, Enter to select. Emits the chosen variant.
 */
@Component({
  selector: 'app-sku-picker',
  template: `
    <div class="combo">
      <input
        class="input"
        type="text"
        role="combobox"
        autocomplete="off"
        [id]="inputId()"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="listId"
        [attr.aria-activedescendant]="open() && active() >= 0 ? listId + '-' + active() : null"
        [placeholder]="placeholder()"
        [value]="label()"
        (input)="onInput($any($event.target).value)"
        (focus)="onFocus()"
        (keydown)="onKeydown($event)"
      />
      @if (open()) {
        <ul class="listbox" role="listbox" [id]="listId">
          @if (loading()) {
            <li class="hint">Searching…</li>
          } @else if (!results().length) {
            <li class="hint">No matching active SKUs</li>
          }
          @for (v of results(); track v.id; let i = $index) {
            <li
              role="option"
              [id]="listId + '-' + i"
              [attr.aria-selected]="i === active()"
              [class.active]="i === active()"
              (mousedown)="$event.preventDefault(); choose(v)"
            >
              <span class="mono sku">{{ v.sku }}</span>
              <span class="name">{{ v.name }}</span>
              <span class="subtle">{{ v.unitOfMeasure.code }}</span>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    .combo {
      position: relative;
    }
    .listbox {
      position: absolute;
      z-index: var(--z-dropdown);
      left: 0;
      right: 0;
      top: calc(100% + 2px);
      max-height: 260px;
      overflow-y: auto;
      margin: 0;
      padding: var(--space-1);
      list-style: none;
      background: var(--color-surface-raised);
      border: var(--border-width) solid var(--color-border);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-lg);
    }
    li[role='option'] {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: var(--space-3);
      align-items: center;
      padding: var(--space-2) var(--space-3);
      border-radius: var(--radius-sm);
      cursor: pointer;
    }
    li.active,
    li[role='option']:hover {
      background: var(--color-primary-soft);
    }
    .sku {
      font-weight: var(--weight-semibold);
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hint {
      padding: var(--space-2) var(--space-3);
      color: var(--color-text-muted);
    }
  `,
})
export class SkuPickerComponent {
  private readonly api = inject(ApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly inputId = input('sku-picker');
  readonly placeholder = input('Search SKU or product…');
  /** Restrict to SKUs offered by this supplier (purchase orders). */
  readonly supplierId = input<string | null>(null);
  readonly selected = output<Variant>();

  readonly listId = `sku-list-${Math.random().toString(36).slice(2, 8)}`;
  readonly label = signal('');
  readonly results = signal<Variant[]>([]);
  readonly open = signal(false);
  readonly loading = signal(false);
  readonly active = signal(-1);
  private readonly search$ = new Subject<string>();

  constructor() {
    const sub = this.search$
      .pipe(
        debounceTime(200),
        switchMap((term) => {
          this.loading.set(true);
          return this.api
            .get<Page<Variant>>('/variants', {
              search: term || undefined,
              status: 'active',
              supplierId: this.supplierId() ?? undefined,
              pageSize: 10,
            })
            .pipe(catchError(() => of({ items: [] as Variant[] } as Page<Variant>)));
        }),
      )
      .subscribe((page) => {
        this.loading.set(false);
        this.results.set(page.items);
        this.active.set(page.items.length ? 0 : -1);
      });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  onFocus(): void {
    this.open.set(true);
    this.search$.next(this.label());
  }

  onInput(value: string): void {
    this.label.set(value);
    this.open.set(true);
    this.search$.next(value.trim());
  }

  onKeydown(event: KeyboardEvent): void {
    const count = this.results().length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.open.set(true);
      this.active.set(count ? (this.active() + 1) % count : -1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.active.set(count ? (this.active() - 1 + count) % count : -1);
    } else if (event.key === 'Enter' && this.open() && this.active() >= 0) {
      event.preventDefault();
      this.choose(this.results()[this.active()]);
    } else if (event.key === 'Escape') {
      this.open.set(false);
    }
  }

  choose(variant: Variant): void {
    this.label.set(`${variant.sku} — ${variant.name}`);
    this.open.set(false);
    this.selected.emit(variant);
  }

  /** Clear the input after the parent consumed the selection. */
  reset(): void {
    this.label.set('');
    this.results.set([]);
  }

  @HostListener('document:mousedown', ['$event'])
  onOutsideClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
