import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, Page } from '../../core/api/api.service';
import { Movement, WarehouseListItem } from '../../core/api/models';
import {
  ColumnDirective,
  DataTableComponent,
  PaginationComponent,
} from '../../shared/components/data-table';
import { PageHeaderComponent } from '../../shared/components/page';
import { ListState } from '../../shared/list-state';
import { SignedQuantityPipe, QuantityPipe } from '../../shared/pipes';
import { MOVEMENT_LABELS, ReferenceDataService } from '../../shared/reference-data';

type MovementFilters = {
  movementType?: string;
  warehouseId?: string;
  from?: string;
  to?: string;
};

@Component({
  selector: 'app-movements',
  imports: [
    DatePipe,
    RouterLink,
    PageHeaderComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    SignedQuantityPipe,
    QuantityPipe,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Stock movements"
        subtitle="Immutable ledger of every stock change, with the running balance after each movement"
      />
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search SKU, product or receipt…"
            aria-label="Search movements"
            (input)="list.onSearch($any($event.target).value)"
          />
          <select
            class="select"
            aria-label="Filter by movement type"
            (change)="list.setFilter('movementType', $any($event.target).value || undefined)"
          >
            <option value="">All types</option>
            @for (t of types; track t[0]) {
              <option [value]="t[0]">{{ t[1] }}</option>
            }
          </select>
          <select
            class="select"
            aria-label="Filter by warehouse"
            (change)="list.setFilter('warehouseId', $any($event.target).value || undefined)"
          >
            <option value="">All warehouses</option>
            @for (w of warehouses(); track w.id) {
              <option [value]="w.id">{{ w.code }}</option>
            }
          </select>
          <label class="inline-field"
            >From
            <input
              class="input"
              type="date"
              (change)="list.setFilter('from', $any($event.target).value || undefined)"
          /></label>
          <label class="inline-field"
            >To
            <input
              class="input"
              type="date"
              (change)="list.setFilter('to', $any($event.target).value || undefined)"
          /></label>
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          (retry)="list.load()"
          caption="Stock movements"
          emptyTitle="No stock movements"
          emptyMessage="Movements appear when goods are received or stock is adjusted."
        >
          <ng-template appColumn="when" header="When" let-m>
            <span class="nowrap">{{ m.occurredAt | date: 'medium' }}</span>
          </ng-template>
          <ng-template appColumn="type" header="Type" let-m>
            <span
              class="badge"
              [class.badge-success]="m.quantity > 0"
              [class.badge-warning]="m.quantity < 0"
              >{{ label(m.movementType) }}</span
            >
          </ng-template>
          <ng-template appColumn="sku" header="SKU" let-m>
            <span class="mono">{{ m.sku }}</span>
            <div class="subtle">{{ m.productName }}</div>
          </ng-template>
          <ng-template appColumn="location" header="Location" let-m>
            <span class="mono">{{ m.warehouseCode }} / {{ m.locationPath }}</span>
          </ng-template>
          <ng-template appColumn="qty" header="Quantity" align="right" let-m>
            <strong [class.text-success]="m.quantity > 0" [class.text-danger]="m.quantity < 0">{{
              m.quantity | signedQty
            }}</strong>
          </ng-template>
          <ng-template appColumn="balance" header="Balance after" align="right" let-m>{{
            m.balanceAfter | qty
          }}</ng-template>
          <ng-template appColumn="reference" header="Reference" let-m>
            @if (m.referenceType === 'goods_receipt') {
              <a
                routerLink="/purchasing/receipts"
                [queryParams]="{ open: m.referenceId }"
                class="mono"
                >{{ m.referenceNumber }}</a
              >
            } @else {
              <span>{{ m.reason ?? 'Manual adjustment' }}</span>
            }
          </ng-template>
          <ng-template appColumn="user" header="By" let-m>
            <span class="subtle">{{ m.createdBy ?? '—' }}</span>
          </ng-template>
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
    .inline-field {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      color: var(--color-text-muted);
    }
    .nowrap {
      white-space: nowrap;
    }
  `,
})
export class MovementsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly refs = inject(ReferenceDataService);
  readonly types = Object.entries(MOVEMENT_LABELS);
  readonly warehouses = signal<WarehouseListItem[]>([]);
  readonly list = new ListState<Movement, MovementFilters>(
    (q) => this.api.get<Page<Movement>>('/inventory/movements', q),
    {},
  );

  label(type: string): string {
    return MOVEMENT_LABELS[type] ?? type;
  }

  ngOnInit(): void {
    this.list.load();
    void this.refs.activeWarehouses().then((w) => this.warehouses.set(w));
  }
}
