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
