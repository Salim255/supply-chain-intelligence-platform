import { DatePipe, JsonPipe } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { ApiService, Page } from '../../core/api/api.service';
import {
  ColumnDirective,
  DataTableComponent,
  PaginationComponent,
} from '../../shared/components/data-table';
import { PageHeaderComponent } from '../../shared/components/page';
import { ListState } from '../../shared/list-state';

interface AuditRow {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string | null;
  metadata: Record<string, unknown>;
  actorEmail: string | null;
  ip: string | null;
  occurredAt: string;
}

@Component({
  selector: 'app-audit',
  imports: [
    DatePipe,
    JsonPipe,
    PageHeaderComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Audit log"
        subtitle="Immutable record of security and business events in this organization"
      />
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search summary or user…"
            aria-label="Search audit events"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by entity"
            (change)="list.setFilter('entityType', $any($event.target).value || undefined)"
          >
            <option value="">All entities</option>
            @for (t of entityTypes; track t) {
              <option [value]="t">{{ t.replace('_', ' ') }}</option>
            }
          </select>
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          (retry)="list.load()"
          caption="Audit events"
          emptyTitle="No audit events"
        >
          <ng-template appColumn="time" header="Time" let-e
            ><span class="nowrap">{{ e.occurredAt | date: 'medium' }}</span></ng-template
          >
          <ng-template appColumn="actor" header="User" let-e>{{
            e.actorEmail ?? 'System'
          }}</ng-template>
          <ng-template appColumn="action" header="Action" let-e
            ><code>{{ e.action }}</code></ng-template
          >
          <ng-template appColumn="summary" header="Details" let-e>
            <div>{{ e.summary ?? '' }}</div>
            @if (hasMetadata(e)) {
              <details>
                <summary class="subtle">Metadata</summary>
                <pre>{{ e.metadata | json }}</pre>
              </details>
            }
          </ng-template>
          <ng-template appColumn="ip" header="IP" let-e
            ><span class="subtle">{{ e.ip ?? '—' }}</span></ng-template
          >
        </app-data-table>
        <app-pagination
          [page]="list.page()"
          [pageSize]="list.pageSize()"
          [total]="list.result()?.total ?? 0"
          [totalPages]="list.result()?.totalPages ?? 1"
          (pageChange)="list.goTo($event)"
        />
      </section>
    </div>
  `,
  styles: `
    .nowrap {
      white-space: nowrap;
    }
    pre {
      margin: var(--space-1) 0 0;
      font-size: var(--text-xs);
      white-space: pre-wrap;
    }
  `,
})
export class AuditComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly entityTypes = [
    'user',
    'session',
    'organization',
    'product',
    'product_variant',
    'supplier',
    'warehouse',
    'storage_location',
    'inventory_adjustment',
    'purchase_order',
    'goods_receipt',
    'customer',
    'sales_order',
  ];
  readonly list = new ListState<AuditRow, { entityType?: string }>(
    (q) => this.api.get<Page<AuditRow>>('/audit-events', q),
    {},
  );

  ngOnInit(): void {
    this.list.load();
  }

  hasMetadata(e: AuditRow): boolean {
    return Object.keys(e.metadata ?? {}).length > 0;
  }
}
