import { DatePipe, DOCUMENT } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { EChartsCoreOption } from 'echarts/core';
import { NgxEchartsDirective } from 'ngx-echarts';
import { firstValueFrom } from 'rxjs';
import { ApiError, ApiService } from '../../core/api/api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/ui/theme.service';
import { ErrorStateComponent, LoadingComponent } from '../../shared/components/data-table';
import { PageHeaderComponent, StatusBadgeComponent } from '../../shared/components/page';
import { formatDecimal, QuantityPipe, SignedQuantityPipe } from '../../shared/pipes';
import { MOVEMENT_LABELS } from '../../shared/reference-data';

interface MoneyByCurrency {
  currency: string;
  amount: string;
}

export interface DashboardSummary {
  generatedAt: string;
  catalog: {
    activeProducts: number;
    activeSkus: number;
    activeSuppliers: number;
    activeWarehouses: number;
  } | null;
  inventory: {
    unitsOnHand: number;
    unitsAvailable: number;
    skusInStock: number;
    skusOutOfStock: number;
    stockValue: { method: string; amounts: MoneyByCurrency[]; unvaluedUnits: number };
    stockByWarehouse: Array<{
      id: string;
      code: string;
      name: string;
      units: number;
      skus: number;
    }>;
    movementsLast30Days: Array<{ date: string; inbound: number; outbound: number }>;
    recentMovements: Array<{
      id: string;
      movementType: string;
      sku: string;
      location: string;
      quantity: number;
      balanceAfter: number;
      occurredAt: string;
    }>;
  } | null;
  purchasing: {
    ordersByStatus: Array<{ status: string; count: number }>;
    openOrders: number;
    overdueOrders: number;
    outstandingValue: MoneyByCurrency[];
  } | null;
  sales: { draftOrders: number; activeCustomers: number; draftValue: MoneyByCurrency[] } | null;
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  confirmed: 'Confirmed',
  partially_received: 'Partially received',
  received: 'Received',
  cancelled: 'Cancelled',
};

/** "EUR 5,000.00 · USD 120.00", or "—" when empty. */
function moneyList(values: MoneyByCurrency[]): string {
  return values.length
    ? values.map((v) => `${v.currency} ${formatDecimal(v.amount)}`).join(' · ')
    : '—';
}

@Component({
  selector: 'app-dashboard',
  imports: [
    DatePipe,
    RouterLink,
    NgxEchartsDirective,
    PageHeaderComponent,
    StatusBadgeComponent,
    LoadingComponent,
    ErrorStateComponent,
    QuantityPipe,
    SignedQuantityPipe,
  ],
  template: `
    <div class="page">
      <app-page-header title="Dashboard" [subtitle]="auth.activeOrganization()?.name">
        @if (data(); as d) {
          <span class="subtle">Updated {{ d.generatedAt | date: 'mediumTime' }}</span>
          <button class="btn btn-secondary" type="button" (click)="load()">Refresh</button>
        }
      </app-page-header>

      @if (error()) {
        <div class="card"><app-error-state [message]="error()!" (retry)="load()" /></div>
      } @else if (!data()) {
        <div class="card"><app-loading /></div>
      } @else {
        @let d = data()!;
        <section class="kpis" aria-label="Key figures">
          @if (d.inventory; as inv) {
            <a class="kpi card" routerLink="/inventory">
              <span class="kpi-label">Units on hand</span>
              <span class="kpi-value">{{ inv.unitsOnHand | qty }}</span>
              <span class="kpi-note">{{ inv.unitsAvailable | qty }} available</span>
            </a>
            <a class="kpi card" routerLink="/inventory">
              <span class="kpi-label">SKUs in stock</span>
              <span class="kpi-value">{{ inv.skusInStock | qty }}</span>
              <span class="kpi-note" [class.text-danger]="inv.skusOutOfStock > 0"
                >{{ inv.skusOutOfStock | qty }} active SKUs out of stock</span
              >
            </a>
            <div class="kpi card">
              <span class="kpi-label">Stock value</span>
              <span class="kpi-value kpi-money">{{ money(inv.stockValue.amounts) }}</span>
              <span class="kpi-note">
                At last purchase price
                @if (inv.stockValue.unvaluedUnits > 0) {
                  · {{ inv.stockValue.unvaluedUnits | qty }} units without a purchase price
                }
              </span>
            </div>
          }
          @if (d.purchasing; as p) {
            <a class="kpi card" routerLink="/purchasing/orders">
              <span class="kpi-label">Open purchase orders</span>
              <span class="kpi-value">{{ p.openOrders | qty }}</span>
              <span class="kpi-note" [class.text-danger]="p.overdueOrders > 0">
                {{ p.overdueOrders | qty }} overdue · {{ money(p.outstandingValue) }} to receive
              </span>
            </a>
          }
          @if (d.sales; as s) {
            <a class="kpi card" routerLink="/sales/orders">
              <span class="kpi-label">Draft sales orders</span>
              <span class="kpi-value">{{ s.draftOrders | qty }}</span>
              <span class="kpi-note"
                >{{ money(s.draftValue) }} · {{ s.activeCustomers | qty }} active customers</span
              >
            </a>
          }
          @if (d.catalog; as c) {
            <a class="kpi card" routerLink="/products">
              <span class="kpi-label">Active SKUs</span>
              <span class="kpi-value">{{ c.activeSkus | qty }}</span>
              <span class="kpi-note"
                >{{ c.activeProducts | qty }} products · {{ c.activeSuppliers | qty }} suppliers ·
                {{ c.activeWarehouses | qty }} warehouses</span
              >
            </a>
          }
        </section>

        @if (d.inventory; as inv) {
          <section class="card chart-card">
            <div class="card-header">
              <div>
                <h2>Stock movements, last 30 days</h2>
                <p class="subtle">
                  Units received or added (inbound) and issued or removed (outbound) per day, UTC
                </p>
              </div>
            </div>
            <div
              class="chart"
              echarts
              [options]="movementOptions()"
              [autoResize]="true"
              role="img"
              [attr.aria-label]="
                'Bar chart of inbound and outbound units per day; ' +
                movementTotals() +
                '. A data table follows.'
              "
            ></div>
            <details class="data-table">
              <summary>Show data table</summary>
              <table class="table">
                <caption class="sr-only">
                  Units moved per day
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col" class="num">Inbound</th>
                    <th scope="col" class="num">Outbound</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of inv.movementsLast30Days; track m.date) {
                    <tr>
                      <td>{{ m.date | date: 'mediumDate' }}</td>
                      <td class="num">{{ m.inbound | qty }}</td>
                      <td class="num">{{ m.outbound | qty }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </details>
          </section>
        }

        <div class="grid-2">
          @if (d.inventory; as inv) {
            <section class="card chart-card">
              <div class="card-header"><h2>Units on hand by warehouse</h2></div>
              @if (inv.stockByWarehouse.length) {
                <div
                  class="chart chart-sm"
                  echarts
                  [options]="warehouseOptions()"
                  [autoResize]="true"
                  role="img"
                  aria-label="Bar chart of units on hand per warehouse. A data table follows."
                ></div>
                <details class="data-table">
                  <summary>Show data table</summary>
                  <table class="table">
                    <caption class="sr-only">
                      Units on hand by warehouse
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Warehouse</th>
                        <th scope="col" class="num">Units</th>
                        <th scope="col" class="num">SKUs</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (w of inv.stockByWarehouse; track w.id) {
                        <tr>
                          <td>{{ w.code }} · {{ w.name }}</td>
                          <td class="num">{{ w.units | qty }}</td>
                          <td class="num">{{ w.skus | qty }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </details>
              } @else {
                <p class="empty">No active warehouses yet.</p>
              }
            </section>
          }
          @if (d.purchasing; as p) {
            <section class="card chart-card">
              <div class="card-header"><h2>Purchase orders by status</h2></div>
              <div
                class="chart chart-sm"
                echarts
                [options]="statusOptions()"
                [autoResize]="true"
                role="img"
                aria-label="Bar chart of the number of purchase orders per status. A data table follows."
              ></div>
              <details class="data-table">
                <summary>Show data table</summary>
                <table class="table">
                  <caption class="sr-only">
                    Purchase orders by status
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Status</th>
                      <th scope="col" class="num">Orders</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of p.ordersByStatus; track s.status) {
                      <tr>
                        <td><app-status-badge [status]="s.status" /></td>
                        <td class="num">{{ s.count | qty }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </details>
            </section>
          }
        </div>

        @if (d.inventory; as inv) {
          <section class="card">
            <div class="card-header">
              <h2>Recent stock movements</h2>
              <a routerLink="/inventory/movements" class="btn btn-ghost btn-sm">View ledger</a>
            </div>
            @if (inv.recentMovements.length) {
              <table class="table">
                <caption class="sr-only">
                  Recent stock movements
                </caption>
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Type</th>
                    <th scope="col">SKU</th>
                    <th scope="col">Location</th>
                    <th scope="col" class="num">Quantity</th>
                    <th scope="col" class="num">Balance after</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of inv.recentMovements; track m.id) {
                    <tr>
                      <td>{{ m.occurredAt | date: 'short' }}</td>
                      <td>{{ movementLabel(m.movementType) }}</td>
                      <td class="mono">{{ m.sku }}</td>
                      <td class="mono">{{ m.location }}</td>
                      <td
                        class="num"
                        [class.text-success]="m.quantity > 0"
                        [class.text-danger]="m.quantity < 0"
                      >
                        {{ m.quantity | signedQty }}
                      </td>
                      <td class="num">{{ m.balanceAfter | qty }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            } @else {
              <p class="empty">
                No stock movements yet. Receive a purchase order or record opening stock.
              </p>
            }
          </section>
        }
      }
    </div>
  `,
  styles: `
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: var(--space-4);
    }
    .kpi {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      padding: var(--space-4) var(--space-5);
      color: inherit;
      text-decoration: none;
    }
    a.kpi:hover {
      border-color: var(--color-border-strong);
    }
    .kpi-label {
      color: var(--color-text-muted);
      font-size: var(--text-sm);
    }
    .kpi-value {
      font-size: 1.75rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
    }
    .kpi-money {
      font-size: 1.25rem;
    }
    .kpi-note {
      color: var(--color-text-subtle);
      font-size: var(--text-sm);
    }
    .chart {
      height: 280px;
      padding: 0 var(--space-3);
    }
    .chart-sm {
      height: 240px;
    }
    .data-table {
      padding: var(--space-2) var(--space-5) var(--space-4);
    }
    .data-table summary {
      cursor: pointer;
      color: var(--color-text-muted);
      font-size: var(--text-sm);
    }
    .data-table table {
      margin-top: var(--space-2);
    }
    .empty {
      padding: var(--space-5);
      color: var(--color-text-muted);
    }
  `,
})
export class DashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly theme = inject(ThemeService);
  private readonly document = inject(DOCUMENT);
  readonly auth = inject(AuthService);
  readonly data = signal<DashboardSummary | null>(null);
  readonly error = signal<string | null>(null);
  readonly money = moneyList;

  /** Chart colours resolved from the active theme's CSS custom properties. */
  private readonly palette = computed(() => {
    this.theme.effective();
    const css = getComputedStyle(this.document.documentElement);
    const v = (name: string) => css.getPropertyValue(name).trim();
    return {
      series1: v('--viz-series-1'),
      series2: v('--viz-series-2'),
      text: v('--color-text'),
      muted: v('--color-text-muted'),
      grid: v('--color-border'),
      surface: v('--color-surface'),
    };
  });

  readonly movementTotals = computed(() => {
    const days = this.data()?.inventory?.movementsLast30Days ?? [];
    const sum = (k: 'inbound' | 'outbound') => days.reduce((n, d) => n + d[k], 0);
    return `${sum('inbound')} units inbound and ${sum('outbound')} units outbound in total`;
  });

  private axisBase() {
    const c = this.palette();
    return {
      axisLine: { lineStyle: { color: c.grid } },
      axisTick: { show: false },
      axisLabel: { color: c.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: c.grid, type: 'dashed' as const } },
    };
  }

  private tooltip(trigger: 'axis' | 'item') {
    const c = this.palette();
    return {
      trigger,
      axisPointer: { type: 'shadow' as const },
      backgroundColor: c.surface,
      borderColor: c.grid,
      textStyle: { color: c.text, fontSize: 12 },
      valueFormatter: (v: unknown) => `${Number(v).toLocaleString()} units`,
    };
  }

  readonly movementOptions = computed<EChartsCoreOption>(() => {
    const c = this.palette();
    const days = this.data()?.inventory?.movementsLast30Days ?? [];
    const label = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      });
    const bar = (name: string, color: string, values: number[]) => ({
      name,
      type: 'bar',
      data: values,
      barMaxWidth: 10,
      barGap: '20%',
      itemStyle: { color, borderRadius: [4, 4, 0, 0] },
      emphasis: { focus: 'series' },
    });
    return {
      animationDuration: 300,
      grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 12, itemHeight: 12, textStyle: { color: c.text } },
      tooltip: this.tooltip('axis'),
      xAxis: {
        type: 'category',
        data: days.map((d) => label(d.date)),
        ...this.axisBase(),
        splitLine: { show: false },
      },
      yAxis: { type: 'value', minInterval: 1, ...this.axisBase(), axisLine: { show: false } },
      series: [
        bar(
          'Inbound',
          c.series1,
          days.map((d) => d.inbound),
        ),
        bar(
          'Outbound',
          c.series2,
          days.map((d) => d.outbound),
        ),
      ],
    };
  });

  /** Single-series horizontal bars with direct value labels (few bars, one colour, no legend). */
  private horizontalBars(categories: string[], values: number[]): EChartsCoreOption {
    const c = this.palette();
    return {
      animationDuration: 300,
      grid: { left: 8, right: 48, top: 8, bottom: 8, containLabel: true },
      tooltip: this.tooltip('item'),
      xAxis: { type: 'value', minInterval: 1, ...this.axisBase(), axisLine: { show: false } },
      yAxis: {
        type: 'category',
        data: categories,
        inverse: true,
        ...this.axisBase(),
        axisLabel: { color: c.text, fontSize: 12 },
      },
      series: [
        {
          type: 'bar',
          data: values,
          barMaxWidth: 18,
          itemStyle: { color: c.series1, borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: 'right', color: c.text, fontSize: 12, formatter: '{c}' },
        },
      ],
    };
  }

  readonly warehouseOptions = computed(() => {
    const rows = this.data()?.inventory?.stockByWarehouse ?? [];
    return this.horizontalBars(
      rows.map((w) => w.code),
      rows.map((w) => w.units),
    );
  });

  readonly statusOptions = computed(() => {
    const rows = this.data()?.purchasing?.ordersByStatus ?? [];
    return this.horizontalBars(
      rows.map((s) => STATUS_LABELS[s.status] ?? s.status),
      rows.map((s) => s.count),
    );
  });

  movementLabel(type: string): string {
    return MOVEMENT_LABELS[type] ?? type;
  }

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    try {
      this.data.set(await firstValueFrom(this.api.get<DashboardSummary>('/dashboard')));
    } catch (e) {
      this.error.set(ApiError.from(e).message);
    }
  }
}
