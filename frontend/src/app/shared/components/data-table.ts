import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  contentChildren,
  Directive,
  input,
  output,
  TemplateRef,
  inject,
} from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleAlert,
  Inbox,
  RefreshCw,
} from '../icons';

/** Declares one table column: <ng-template appColumn="sku" header="SKU" let-row>…</ng-template> */
@Directive({ selector: 'ng-template[appColumn]' })
export class ColumnDirective {
  readonly key = input.required<string>({ alias: 'appColumn' });
  readonly header = input('');
  readonly align = input<'left' | 'right' | 'center'>('left');
  readonly width = input<string | undefined>(undefined);
  readonly template = inject<TemplateRef<{ $implicit: unknown; index: number }>>(TemplateRef);
}

@Component({
  selector: 'app-empty-state',
  imports: [LucideAngularModule],
  template: `
    <div class="empty" role="status">
      <lucide-icon [img]="Inbox" [size]="32" />
      <h3>{{ title() }}</h3>
      @if (message()) {
        <p>{{ message() }}</p>
      }
      <ng-content />
    </div>
  `,
  styles: `
    .empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-10) var(--space-6);
      text-align: center;
      color: var(--color-text-muted);
    }
    lucide-icon {
      color: var(--color-text-subtle);
    }
    h3 {
      color: var(--color-text);
      font-size: var(--text-lg);
    }
    p {
      max-width: 460px;
    }
  `,
})
export class EmptyStateComponent {
  readonly title = input('Nothing here yet');
  readonly message = input<string | undefined>(undefined);
  readonly Inbox = Inbox;
}

@Component({
  selector: 'app-error-state',
  imports: [LucideAngularModule],
  template: `
    <div class="error" role="alert">
      <lucide-icon [img]="CircleAlert" [size]="28" />
      <h3>Could not load data</h3>
      <p>{{ message() }}</p>
      <button type="button" class="btn btn-secondary btn-sm" (click)="retry.emit()">
        <lucide-icon [img]="RefreshCw" [size]="14" /> Retry
      </button>
    </div>
  `,
  styles: `
    .error {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-10) var(--space-6);
      text-align: center;
      color: var(--color-text-muted);
    }
    lucide-icon {
      color: var(--color-danger);
    }
    h3 {
      color: var(--color-text);
      font-size: var(--text-lg);
    }
  `,
})
export class ErrorStateComponent {
  readonly message = input('An unexpected error occurred.');
  readonly retry = output<void>();
  readonly CircleAlert = CircleAlert;
  readonly RefreshCw = RefreshCw;
}

@Component({
  selector: 'app-loading',
  template: `<div class="loading" role="status" aria-live="polite">
    <span class="spinner"></span> {{ label() }}
  </div>`,
  styles: `
    .loading {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
      padding: var(--space-10);
      color: var(--color-text-muted);
    }
  `,
})
export class LoadingComponent {
  readonly label = input('Loading…');
}

/** Generic data table with loading, error and empty states and keyboard-activatable rows. */
@Component({
  selector: 'app-data-table',
  imports: [NgTemplateOutlet, EmptyStateComponent, ErrorStateComponent, LoadingComponent],
  template: `
    @if (error()) {
      <app-error-state [message]="error()!" (retry)="retry.emit()" />
    } @else if (loading() && !rows().length) {
      <app-loading />
    } @else if (!rows().length) {
      <app-empty-state [title]="emptyTitle()" [message]="emptyMessage()" />
    } @else {
      <div class="table-wrap" [class.dim]="loading()">
        <table class="table">
          @if (caption()) {
            <caption class="sr-only">
              {{
                caption()
              }}
            </caption>
          }
          <thead>
            <tr>
              @for (col of columns(); track col.key()) {
                <th scope="col" [style.text-align]="col.align()" [style.width]="col.width()">
                  {{ col.header() }}
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track trackRow(row, $index); let i = $index) {
              <tr
                [class.clickable]="clickable()"
                [attr.tabindex]="clickable() ? 0 : null"
                (click)="clickable() && rowActivated.emit(row)"
                (keydown.enter)="clickable() && rowActivated.emit(row)"
              >
                @for (col of columns(); track col.key()) {
                  <td [style.text-align]="col.align()" [class.num]="col.align() === 'right'">
                    <ng-container
                      *ngTemplateOutlet="col.template; context: { $implicit: row, index: i }"
                    />
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    .dim {
      opacity: 0.6;
      transition: opacity var(--transition-fast);
    }
  `,
})
export class DataTableComponent<T> {
  readonly rows = input<T[]>([]);
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly clickable = input(false);
  readonly caption = input<string | undefined>(undefined);
  readonly emptyTitle = input('No records found');
  readonly emptyMessage = input<string | undefined>(undefined);
  readonly rowActivated = output<T>();
  readonly retry = output<void>();
  readonly columns = contentChildren(ColumnDirective);

  trackRow(row: T, index: number): unknown {
    return (row as { id?: unknown })?.id ?? index;
  }
}

@Component({
  selector: 'app-pagination',
  imports: [LucideAngularModule],
  template: `
    @if (total() > 0) {
      <nav class="pagination" aria-label="Pagination">
        <span class="summary"> {{ from() }}–{{ to() }} of {{ total() }} </span>
        <div class="controls">
          <button
            type="button"
            class="btn btn-ghost btn-icon btn-sm"
            aria-label="First page"
            [disabled]="page() <= 1"
            (click)="go(1)"
          >
            <lucide-icon [img]="ChevronsLeft" [size]="16" />
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-icon btn-sm"
            aria-label="Previous page"
            [disabled]="page() <= 1"
            (click)="go(page() - 1)"
          >
            <lucide-icon [img]="ChevronLeft" [size]="16" />
          </button>
          <span class="page" aria-current="page">Page {{ page() }} of {{ totalPages() }}</span>
          <button
            type="button"
            class="btn btn-ghost btn-icon btn-sm"
            aria-label="Next page"
            [disabled]="page() >= totalPages()"
            (click)="go(page() + 1)"
          >
            <lucide-icon [img]="ChevronRight" [size]="16" />
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-icon btn-sm"
            aria-label="Last page"
            [disabled]="page() >= totalPages()"
            (click)="go(totalPages())"
          >
            <lucide-icon [img]="ChevronsRight" [size]="16" />
          </button>
        </div>
      </nav>
    }
  `,
  styles: `
    .pagination {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-5);
      border-top: var(--border-width) solid var(--color-border);
      color: var(--color-text-muted);
      font-size: var(--text-sm);
    }
    .controls {
      display: flex;
      align-items: center;
      gap: var(--space-1);
    }
    .page {
      padding: 0 var(--space-2);
    }
  `,
})
export class PaginationComponent {
  readonly page = input(1);
  readonly pageSize = input(25);
  readonly total = input(0);
  readonly totalPages = input(1);
  readonly pageChange = output<number>();
  readonly ChevronLeft = ChevronLeft;
  readonly ChevronRight = ChevronRight;
  readonly ChevronsLeft = ChevronsLeft;
  readonly ChevronsRight = ChevronsRight;

  from(): number {
    return (this.page() - 1) * this.pageSize() + 1;
  }
  to(): number {
    return Math.min(this.page() * this.pageSize(), this.total());
  }
  go(page: number): void {
    if (page >= 1 && page <= this.totalPages() && page !== this.page()) this.pageChange.emit(page);
  }
}
