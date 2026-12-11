import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService, Page } from '../../core/api/api.service';
import { GoodsReceipt, GoodsReceiptListItem } from '../../core/api/models';
import {
  ColumnDirective,
  DataTableComponent,
  PaginationComponent,
} from '../../shared/components/data-table';
import { ModalComponent } from '../../shared/components/overlays';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { ListState } from '../../shared/list-state';
import { MoneyPipe, QuantityPipe } from '../../shared/pipes';
import { ToastService } from '../../core/ui/toast.service';

@Component({
  selector: 'app-goods-receipts',
  imports: [
    DatePipe,
    RouterLink,
    PageHeaderComponent,
    StatusBadgeComponent,
    DataTableComponent,
    ColumnDirective,
    PaginationComponent,
    ModalComponent,
    MoneyPipe,
    QuantityPipe,
  ],
  template: `
    <div class="page">
      <app-page-header
        title="Goods receipts"
        subtitle="Deliveries received against purchase orders. Receipts are immutable."
      />
      <section class="card">
        <div class="toolbar">
          <input
            class="input search"
            type="search"
            placeholder="Search receipt, PO number or supplier…"
            aria-label="Search goods receipts"
            (input)="list.onSearch($any($event.target).value)"
          />
        </div>
        <app-data-table
          [rows]="list.items()"
          [loading]="list.loading()"
          [error]="list.error()"
          [clickable]="true"
          (rowActivated)="show($event.id)"
          (retry)="list.load()"
          caption="Goods receipts"
          emptyTitle="No goods receipts"
          emptyMessage="Receipts are created from a confirmed purchase order."
        >
          <ng-template appColumn="number" header="Receipt" let-r
            ><strong class="mono">{{ r.number }}</strong></ng-template
          >
          <ng-template appColumn="date" header="Received" let-r>{{
            r.receivedAt | date: 'medium'
          }}</ng-template>
          <ng-template appColumn="po" header="Purchase order" let-r
            ><span class="mono">{{ r.purchaseOrder.number }}</span></ng-template
          >
          <ng-template appColumn="supplier" header="Supplier" let-r>{{
            r.supplierName
          }}</ng-template>
          <ng-template appColumn="warehouse" header="Warehouse" let-r
            ><span class="mono">{{ r.warehouseCode }}</span></ng-template
          >
          <ng-template appColumn="units" header="Units" align="right" let-r>{{
            r.units | qty
          }}</ng-template>
          <ng-template appColumn="value" header="Value" align="right" let-r>{{
            r.totalAmount | money: r.currency
          }}</ng-template>
          <ng-template appColumn="by" header="By" let-r
            ><span class="subtle">{{ r.receivedBy ?? '—' }}</span></ng-template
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

    @if (receipt(); as r) {
      <app-modal [title]="'Goods receipt ' + r.number" width="760px" (closed)="close()">
        <dl class="details">
          <div>
            <dt>Purchase order</dt>
            <dd>
              <a [routerLink]="['/purchasing/orders', r.purchaseOrder.id]" class="mono">{{
                r.purchaseOrder.number
              }}</a>
              <app-status-badge [status]="r.purchaseOrder.status" />
            </dd>
          </div>
          <div>
            <dt>Supplier</dt>
            <dd>{{ r.supplier.name }}</dd>
          </div>
          <div>
            <dt>Warehouse</dt>
            <dd>{{ r.warehouse.code }} · {{ r.warehouse.name }}</dd>
          </div>
          <div>
            <dt>Received</dt>
            <dd>{{ r.receivedAt | date: 'medium' }}</dd>
          </div>
          <div>
            <dt>Received by</dt>
            <dd>{{ r.receivedBy ?? '—' }}</dd>
          </div>
          <div>
            <dt>Value</dt>
            <dd>
              <strong>{{ r.totalAmount | money: r.currency }}</strong>
            </dd>
          </div>
        </dl>
        @if (r.notes) {
          <p class="notes">{{ r.notes }}</p>
        }
        <app-data-table [rows]="r.lines" caption="Receipt lines">
          <ng-template appColumn="line" header="PO line" width="4rem" let-l>{{
            l.lineNo
          }}</ng-template>
          <ng-template appColumn="sku" header="SKU" let-l>
            <span class="mono">{{ l.sku }}</span>
            <div class="subtle">{{ l.variantName }}</div>
          </ng-template>
          <ng-template appColumn="location" header="Location" let-l
            ><span class="mono">{{ l.locationPath }}</span></ng-template
          >
          <ng-template appColumn="qty" header="Quantity" align="right" let-l>{{
            l.quantity | qty
          }}</ng-template>
          <ng-template appColumn="price" header="Unit price" align="right" let-l>{{
            l.unitPrice | money: r.currency
          }}</ng-template>
          <ng-template appColumn="total" header="Value" align="right" let-l>{{
            l.lineTotal | money: r.currency
          }}</ng-template>
        </app-data-table>
        <div class="form-actions">
          <button type="button" class="btn btn-primary" (click)="close()">Close</button>
        </div>
      </app-modal>
    }
  `,
  styles: `
    .details {
      margin-bottom: var(--space-4);
    }
    .notes {
      margin-bottom: var(--space-4);
      white-space: pre-wrap;
      color: var(--color-text-muted);
    }
  `,
})
export class GoodsReceiptsComponent implements OnInit {
  /** `?open=<receiptId>` opens a receipt directly (links from movements and orders). */
  readonly open = input<string | undefined>(undefined);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  readonly receipt = signal<GoodsReceipt | null>(null);
  readonly list = new ListState<GoodsReceiptListItem>(
    (q) => this.api.get<Page<GoodsReceiptListItem>>('/goods-receipts', q),
    {},
  );

  constructor() {
    effect(() => {
      const id = this.open();
      if (id) void this.load(id);
    });
  }

  ngOnInit(): void {
    this.list.load();
  }

  show(id: string): void {
    void this.router.navigate([], { queryParams: { open: id } });
  }

  close(): void {
    this.receipt.set(null);
    void this.router.navigate([], { queryParams: {} });
  }

  private async load(id: string): Promise<void> {
    try {
      this.receipt.set(await firstValueFrom(this.api.get<GoodsReceipt>(`/goods-receipts/${id}`)));
    } catch (e) {
      this.toast.error(ApiError.from(e).message);
    }
  }
}
