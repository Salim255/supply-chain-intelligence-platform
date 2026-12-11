/**
 * Permission catalogue. The authoritative copy lives in the database
 * (seeded by migrations 1700000000001 and 1700000000005); an integration test asserts that the
 * two stay identical.
 */
export const Permission = {
  DashboardRead: 'dashboard.read',
  ProductsRead: 'products.read',
  ProductsWrite: 'products.write',
  SuppliersRead: 'suppliers.read',
  SuppliersWrite: 'suppliers.write',
  WarehousesRead: 'warehouses.read',
  WarehousesWrite: 'warehouses.write',
  InventoryRead: 'inventory.read',
  InventoryAdjust: 'inventory.adjust',
  PurchasingRead: 'purchasing.read',
  PurchasingWrite: 'purchasing.write',
  PurchasingReceive: 'purchasing.receive',
  PurchasingApprove: 'purchasing.approve',
  CustomersRead: 'customers.read',
  CustomersWrite: 'customers.write',
  SalesRead: 'sales.read',
  SalesWrite: 'sales.write',
  UsersManage: 'users.manage',
  RolesRead: 'roles.read',
  OrganizationManage: 'organization.manage',
  AuditRead: 'audit.read',
} as const;

export type PermissionCode = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly PermissionCode[] = Object.values(Permission);

export const SystemRole = {
  OrganizationAdministrator: 'organization_administrator',
  InventoryManager: 'inventory_manager',
  WarehouseOperator: 'warehouse_operator',
  PurchasingManager: 'purchasing_manager',
  SalesOperator: 'sales_operator',
  ReadOnlyAnalyst: 'read_only_analyst',
} as const;

export type SystemRoleCode = (typeof SystemRole)[keyof typeof SystemRole];
