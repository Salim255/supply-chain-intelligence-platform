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
