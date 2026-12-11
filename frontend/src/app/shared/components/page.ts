import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-page-header',
  template: `
    <header class="page-header">
      <div class="titles">
        <h1>{{ title() }}</h1>
        @if (subtitle()) {
          <p class="subtitle">{{ subtitle() }}</p>
        }
      </div>
      <div class="actions"><ng-content /></div>
    </header>
  `,
  styles: `
    .page-header {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: var(--space-3);
    }
    .subtitle {
      margin-top: var(--space-1);
      color: var(--color-text-muted);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
  `,
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string | undefined>(undefined);
}

const STATUS_STYLES: Record<string, string> = {
  active: 'badge-success',
  confirmed: 'badge-info',
  partially_received: 'badge-warning',
  received: 'badge-success',
  draft: '',
  cancelled: 'badge-danger',
  archived: '',
  inactive: '',
  disabled: 'badge-danger',
  on_hold: 'badge-warning',
  locked: 'badge-danger',
};

/** Coloured status pill: maps backend status codes to readable labels. */
@Component({
  selector: 'app-status-badge',
  template: `<span class="badge" [class]="'badge ' + cssClass()">{{ label() }}</span>`,
})
export class StatusBadgeComponent {
  readonly status = input.required<string>();
  readonly cssClass = computed(() => STATUS_STYLES[this.status()] ?? '');
  readonly label = computed(() => {
    const s = this.status().replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  });
}
