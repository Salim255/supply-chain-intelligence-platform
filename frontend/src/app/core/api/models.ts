/** Typed views returned by the backend (mirrors backend read models). */

export interface UnitOfMeasure {
  id: string;
  code: string;
  name: string;
}

export interface Category {
  id: string;
  name: string;
  description: string | null;
  productCount: number;
}

export interface Variant {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  name: string;
  unitOfMeasure: UnitOfMeasure;
  barcode: string | null;
  attributes: Record<string, string>;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface SupplierOffer {
  id: string;
  supplierId: string;
  supplierCode: string;
  supplierName: string;
  supplierSku: string | null;
  purchasePrice: string;
  currency: string;
  leadTimeDays: number;
  minOrderQuantity: number;
  isPreferred: boolean;
  status: string;
}

export interface VariantDetail extends Variant {
  suppliers: SupplierOffer[];
}

export interface ProductListItem {
  id: string;
  name: string;
  brand: string | null;
  status: 'active' | 'archived';
  category: { id: string; name: string } | null;
  variantCount: number;
  skus: string[];
  updatedAt: string;
}

export interface ProductDetail {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  status: 'active' | 'archived';
  category: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  variants: Variant[];
}

export interface SupplierListItem {
  id: string;
  code: string;
  name: string;
  status: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  countryCode: string | null;
  currency: string;
  productCount: number;
  primaryContact: string | null;
}

export interface SupplierDetail {
  id: string;
  code: string;
  name: string;
  status: 'active' | 'on_hold' | 'archived';
  email: string | null;
  phone: string | null;
  website: string | null;
  addressLine1: string | null;
  city: string | null;
  countryCode: string | null;
  currency: string;
  paymentTermsDays: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  contacts: Array<{
    id: string;
    name: string;
    roleTitle: string | null;
    email: string | null;
    phone: string | null;
    isPrimary: boolean;
  }>;
  products: Array<{
    id: string;
    productVariantId: string;
    sku: string;
    variantName: string;
    productName: string;
    unitOfMeasure: string;
    supplierSku: string | null;
    purchasePrice: string;
    currency: string;
    leadTimeDays: number;
    minOrderQuantity: number;
    isPreferred: boolean;
    status: string;
  }>;
}

export interface WarehouseListItem {
  id: string;
  code: string;
  name: string;
  city: string | null;
  countryCode: string | null;
  status: 'active' | 'archived';
  locationCount: number;
  onHandUnits?: number;
  skuCount?: number;
}

export interface StorageLocation {
  id: string;
  warehouseId: string;
  parentId: string | null;
  code: string;
  name: string;
  locationType: string;
  status: 'active' | 'archived';
  path: string;
  depth: number;
  warehouseCode?: string;
}

export interface WarehouseDetail {
  id: string;
  code: string;
  name: string;
  addressLine1: string | null;
  city: string | null;
  postalCode: string | null;
  countryCode: string | null;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
  locations: StorageLocation[];
}

// --- Inventory -------------------------------------------------------------------

export interface Balance {
  id: string;
  productVariantId: string;
  sku: string;
  variantName: string;
  productId: string;
  productName: string;
  unitOfMeasure: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  storageLocationId: string;
  locationCode: string;
  locationPath: string;
  onHand: number;
  reserved: number;
  blocked: number;
  available: number;
  updatedAt: string;
}

export type MovementType =
  'receipt' | 'opening_stock' | 'adjustment_in' | 'adjustment_out' | 'issue';

export interface Movement {
  id: string;
  operationId: string;
  movementType: MovementType;
  productVariantId: string;
  sku: string;
  productName: string;
  warehouseCode: string;
  storageLocationId: string;
  locationPath: string;
  quantity: number;
  balanceAfter: number;
  referenceType: 'inventory_adjustment' | 'goods_receipt';
  referenceId: string;
  referenceNumber: string | null;
  reason: string | null;
  createdBy: string | null;
  occurredAt: string;
}

export interface Adjustment {
  id: string;
  operationId: string;
  kind: 'opening_stock' | 'adjustment' | 'issue';
  quantity: number;
  reason: string | null;
  createdAt: string;
  replayed: boolean;
  movements: Movement[];
}

export interface Reconciliation {
  checkedAt: string;
  balancesChecked: number;
  movementsChecked: number;
  consistent: boolean;
  issues: Array<{
    key: string;
    label: string;
    onHand: number;
    movementTotal: number;
    lastBalanceAfter: number | null;
    problem: string;
  }>;
}

export interface LocationOption extends StorageLocation {
  warehouseCode: string;
}

// --- Purchasing ------------------------------------------------------------------

export type PurchaseOrderStatus =
  'draft' | 'confirmed' | 'partially_received' | 'received' | 'cancelled';

interface Ref {
  id: string;
  code: string;
  name: string;
}

export interface PurchaseOrderListItem {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  currency: string;
  orderDate: string;
  expectedDate: string | null;
  totalAmount: string;
  supplier: Ref;
  warehouse: Ref;
  lineCount: number;
  unitsOrdered: number;
  unitsReceived: number;
  createdAt: string;
}

export interface PurchaseOrderLine {
  id: string;
  lineNo: number;
  productVariantId: string;
  sku: string;
  variantName: string;
  productName: string;
  unitOfMeasure: string;
  quantityOrdered: number;
  quantityReceived: number;
  quantityRemaining: number;
  unitPrice: string;
  lineTotal: string;
}

export interface PurchaseOrder {
  id: string;
  number: string;
  status: PurchaseOrderStatus;
  supplier: Ref;
  warehouse: Ref;
  currency: string;
  orderDate: string;
  expectedDate: string | null;
  notes: string | null;
  totalAmount: string;
  unitsOrdered: number;
  unitsReceived: number;
  createdBy: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PurchaseOrderLine[];
  receipts: Array<{
    id: string;
    number: string;
    receivedAt: string;
    totalAmount: string;
    units: number;
    receivedBy: string | null;
  }>;
}

export interface GoodsReceiptListItem {
  id: string;
  number: string;
  receivedAt: string;
  totalAmount: string;
  currency: string;
  receivedBy: string | null;
  purchaseOrder: { id: string; number: string };
  supplierName: string;
  warehouseCode: string;
  units: number;
  lineCount: number;
}

export interface GoodsReceipt {
  id: string;
  number: string;
  operationId: string;
  purchaseOrder: { id: string; number: string; status: PurchaseOrderStatus };
  supplier: Ref;
  warehouse: Ref;
  receivedAt: string;
  notes: string | null;
  currency: string;
  totalAmount: string;
  receivedBy: string | null;
  lines: Array<{
    id: string;
    purchaseOrderLineId: string;
    lineNo: number;
    productVariantId: string;
    sku: string;
    variantName: string;
    storageLocationId: string;
    locationPath: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }>;
}

export interface ReceiptResult {
  replayed: boolean;
  receipt: GoodsReceipt;
  purchaseOrder: PurchaseOrder;
}

// --- Customers and sales -----------------------------------------------------------

export interface CustomerListItem {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  currency: string;
  status: 'active' | 'on_hold' | 'archived';
  city: string | null;
  countryCode: string | null;
  draftOrders: number;
}

export interface CustomerAddress {
  id: string;
  addressType: 'billing' | 'shipping';
  label: string | null;
  line1: string;
  line2: string | null;
  postalCode: string | null;
  city: string;
  countryCode: string;
  isDefault: boolean;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  currency: string;
  paymentTermsDays: number;
  notes: string | null;
  status: 'active' | 'on_hold' | 'archived';
  createdAt: string;
  updatedAt: string;
  addresses: CustomerAddress[];
  draftOrders: number;
}

export interface SalesOrderListItem {
  id: string;
  number: string;
  status: 'draft' | 'cancelled';
  currency: string;
  orderDate: string;
  requestedDate: string | null;
  customerReference: string | null;
  totalAmount: string;
  customer: { id: string; code: string; name: string };
  lineCount: number;
  units: number;
  createdAt: string;
}

export interface SalesOrder {
  id: string;
  number: string;
  status: 'draft' | 'cancelled';
  customer: { id: string; code: string; name: string };
  shippingAddress: { id: string; label: string | null; line1: string; city: string; countryCode: string } | null;
  currency: string;
  orderDate: string;
  requestedDate: string | null;
  customerReference: string | null;
  notes: string | null;
  totalAmount: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: Array<{
    id: string;
    lineNo: number;
    productVariantId: string;
    sku: string;
    variantName: string;
    productName: string;
    unitOfMeasure: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    availableNow: number;
    availability: 'available' | 'partial' | 'unavailable';
  }>;
}
