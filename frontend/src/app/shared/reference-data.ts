import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService, Page } from '../core/api/api.service';
import {
  CustomerListItem,
  LocationOption,
  SupplierListItem,
  WarehouseListItem,
} from '../core/api/models';

/** Option lists for select boxes (active records only, first 100). */
@Injectable({ providedIn: 'root' })
export class ReferenceDataService {
  private readonly api = inject(ApiService);

  async activeWarehouses(): Promise<WarehouseListItem[]> {
    const page = await firstValueFrom(
      this.api.get<Page<WarehouseListItem>>('/warehouses', { status: 'active', pageSize: 100 }),
    );
    return page.items;
  }

  async activeSuppliers(): Promise<SupplierListItem[]> {
    const page = await firstValueFrom(
      this.api.get<Page<SupplierListItem>>('/suppliers', { status: 'active', pageSize: 100 }),
    );
    return page.items;
  }

  async activeCustomers(): Promise<CustomerListItem[]> {
    const page = await firstValueFrom(
      this.api.get<Page<CustomerListItem>>('/customers', { status: 'active', pageSize: 100 }),
    );
    return page.items;
  }

  /** Active storage locations of a warehouse, in hierarchy order. */
  async locations(warehouseId: string): Promise<LocationOption[]> {
    const page = await firstValueFrom(
      this.api.get<Page<LocationOption>>('/storage-locations', { warehouseId, pageSize: 100 }),
    );
    return [...page.items].sort((a, b) => a.path.localeCompare(b.path));
  }
}

/** Client-generated idempotency key for a stock-changing request (one per dialog opening). */
export function newOperationId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // randomUUID is limited to secure contexts; getRandomValues is not. Build an RFC 4122 v4 id.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const MOVEMENT_LABELS: Record<string, string> = {
  receipt: 'Receipt',
  opening_stock: 'Opening stock',
  adjustment_in: 'Adjustment +',
  adjustment_out: 'Adjustment −',
  issue: 'Issue',
};
