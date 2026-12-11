import { Routes } from '@angular/router';
import { Permission } from './core/auth/auth.models';
import { authGuard, guestGuard, permissionGuard } from './core/auth/auth.guards';

/** Lazy-loaded feature routes. Permissions in route data are enforced by permissionGuard (and by the API). */
export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    title: 'Sign in · Supply Chain Intelligence',
    loadComponent: () => import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layouts/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        title: 'Dashboard',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Dashboard', permission: Permission.DashboardRead },
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'products',
        title: 'Products',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Products', permission: Permission.ProductsRead },
        loadComponent: () =>
          import('./features/products/products-list.component').then(
            (m) => m.ProductsListComponent,
          ),
      },
      {
        path: 'products/:id',
        title: 'Product',
        canActivate: [permissionGuard],
        data: {
          breadcrumb: 'Product',
          parentCrumb: { label: 'Products', url: '/products' },
          permission: Permission.ProductsRead,
        },
        loadComponent: () =>
          import('./features/products/product-detail.component').then(
            (m) => m.ProductDetailComponent,
          ),
      },
      {
        path: 'suppliers',
        title: 'Suppliers',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Suppliers', permission: Permission.SuppliersRead },
        loadComponent: () =>
          import('./features/suppliers/suppliers-list.component').then(
            (m) => m.SuppliersListComponent,
          ),
      },
      {
        path: 'suppliers/:id',
        title: 'Supplier',
        canActivate: [permissionGuard],
        data: {
          breadcrumb: 'Supplier',
          parentCrumb: { label: 'Suppliers', url: '/suppliers' },
          permission: Permission.SuppliersRead,
        },
        loadComponent: () =>
          import('./features/suppliers/supplier-detail.component').then(
            (m) => m.SupplierDetailComponent,
          ),
      },
      {
        path: 'warehouses',
        title: 'Warehouses',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Warehouses', permission: Permission.WarehousesRead },
        loadComponent: () =>
          import('./features/warehouses/warehouses-list.component').then(
            (m) => m.WarehousesListComponent,
          ),
      },
      {
        path: 'warehouses/:id',
        title: 'Warehouse',
        canActivate: [permissionGuard],
        data: {
          breadcrumb: 'Warehouse',
          parentCrumb: { label: 'Warehouses', url: '/warehouses' },
          permission: Permission.WarehousesRead,
        },
        loadComponent: () =>
          import('./features/warehouses/warehouse-detail.component').then(
            (m) => m.WarehouseDetailComponent,
          ),
      },
      {
        path: 'inventory',
        title: 'Stock on hand',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Stock on hand', permission: Permission.InventoryRead },
        loadComponent: () =>
          import('./features/inventory/stock.component').then((m) => m.StockComponent),
      },
      {
        path: 'inventory/movements',
        title: 'Stock movements',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Stock movements', permission: Permission.InventoryRead },
        loadComponent: () =>
          import('./features/inventory/movements.component').then((m) => m.MovementsComponent),
      },
      {
        path: 'purchasing/orders',
        title: 'Purchase orders',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Purchase orders', permission: Permission.PurchasingRead },
        loadComponent: () =>
          import('./features/purchasing/purchase-orders-list.component').then(
            (m) => m.PurchaseOrdersListComponent,
          ),
      },
      {
        path: 'purchasing/orders/:id',
        title: 'Purchase order',
        canActivate: [permissionGuard],
        data: {
          breadcrumb: 'Purchase order',
          parentCrumb: { label: 'Purchase orders', url: '/purchasing/orders' },
          permission: Permission.PurchasingRead,
        },
        loadComponent: () =>
          import('./features/purchasing/purchase-order-detail.component').then(
            (m) => m.PurchaseOrderDetailComponent,
          ),
      },
      {
        path: 'purchasing/receipts',
        title: 'Goods receipts',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Goods receipts', permission: Permission.PurchasingRead },
        loadComponent: () =>
          import('./features/purchasing/goods-receipts.component').then(
            (m) => m.GoodsReceiptsComponent,
          ),
      },
      {
        path: 'customers',
        title: 'Customers',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Customers', permission: Permission.CustomersRead },
        loadComponent: () =>
          import('./features/customers/customers-list.component').then(
            (m) => m.CustomersListComponent,
          ),
      },
      {
        path: 'customers/:id',
        title: 'Customer',
        canActivate: [permissionGuard],
        data: {
          breadcrumb: 'Customer',
          parentCrumb: { label: 'Customers', url: '/customers' },
          permission: Permission.CustomersRead,
        },
        loadComponent: () =>
          import('./features/customers/customer-detail.component').then(
            (m) => m.CustomerDetailComponent,
          ),
      },
      {
        path: 'sales/orders',
        title: 'Sales orders',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Sales orders', permission: Permission.SalesRead },
        loadComponent: () =>
          import('./features/sales/sales-orders-list.component').then(
            (m) => m.SalesOrdersListComponent,
          ),
      },
      {
        path: 'sales/orders/:id',
        title: 'Sales order',
        canActivate: [permissionGuard],
        data: {
          breadcrumb: 'Sales order',
          parentCrumb: { label: 'Sales orders', url: '/sales/orders' },
          permission: Permission.SalesRead,
        },
        loadComponent: () =>
          import('./features/sales/sales-order-detail.component').then(
            (m) => m.SalesOrderDetailComponent,
          ),
      },
      {
        path: 'settings/profile',
        title: 'Profile',
        data: { breadcrumb: 'Profile & security' },
        loadComponent: () =>
          import('./features/settings/profile.component').then((m) => m.ProfileComponent),
      },
      {
        path: 'admin/users',
        title: 'Users',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Users', permission: Permission.UsersManage },
        loadComponent: () =>
          import('./features/admin/users.component').then((m) => m.UsersComponent),
      },
      {
        path: 'admin/roles',
        title: 'Roles',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Roles', permission: Permission.RolesRead },
        loadComponent: () =>
          import('./features/admin/roles.component').then((m) => m.RolesComponent),
      },
      {
        path: 'admin/organization',
        title: 'Organization',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Organization', permission: Permission.OrganizationManage },
        loadComponent: () =>
          import('./features/admin/organization.component').then((m) => m.OrganizationComponent),
      },
      {
        path: 'admin/audit',
        title: 'Audit log',
        canActivate: [permissionGuard],
        data: { breadcrumb: 'Audit log', permission: Permission.AuditRead },
        loadComponent: () =>
          import('./features/admin/audit.component').then((m) => m.AuditComponent),
      },
      {
        path: 'forbidden',
        title: 'Access denied',
        data: { breadcrumb: 'Access denied' },
        loadComponent: () =>
          import('./features/errors/error-pages').then((m) => m.ForbiddenComponent),
      },
      {
        path: '**',
        title: 'Not found',
        data: { breadcrumb: 'Not found' },
        loadComponent: () =>
          import('./features/errors/error-pages').then((m) => m.NotFoundComponent),
      },
    ],
  },
];
