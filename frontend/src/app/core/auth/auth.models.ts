export type ThemePreference = 'light' | 'dark' | 'system';

export interface CurrentUser {
  user: {
    id: string;
    email: string;
    fullName: string;
    jobTitle: string | null;
    phone: string | null;
    lastLoginAt: string | null;
  };
  organizations: Array<{
    id: string;
    code: string;
    name: string;
    baseCurrency: string;
    roles: string[];
  }>;
  activeOrganization: {
    id: string;
    code: string;
    name: string;
    baseCurrency: string;
    isSynthetic: boolean;
  } | null;
  permissions: string[];
  preferences: { theme: ThemePreference; pageSize: number };
  session: { expiresAt: string; remember: boolean };
}

/** Permission codes (mirror of the backend catalogue). */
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
