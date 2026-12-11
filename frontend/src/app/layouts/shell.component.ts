import { Component, computed, ElementRef, HostListener, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LucideAngularModule, LucideIconData } from 'lucide-angular';
import { filter } from 'rxjs';
import { Permission, PermissionCode } from '../core/auth/auth.models';
import { AuthService } from '../core/auth/auth.service';
import { ApiError } from '../core/api/api.service';
import { BreadcrumbService } from '../core/ui/breadcrumb.service';
import { ThemeService } from '../core/ui/theme.service';
import { ToastService } from '../core/ui/toast.service';
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileClock,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PackageCheck,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Truck,
  User,
  Users,
  Warehouse,
  X,
} from '../shared/icons';

interface NavItem {
  label: string;
  route: string;
  icon: LucideIconData;
  permission: PermissionCode;
  exact?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAVIGATION: NavSection[] = [
  {
    title: 'Overview',
    items: [
      {
        label: 'Dashboard',
        route: '/dashboard',
        icon: LayoutDashboard,
        permission: Permission.DashboardRead,
      },
    ],
  },
  {
    title: 'Catalog',
    items: [
      { label: 'Products', route: '/products', icon: Package, permission: Permission.ProductsRead },
      {
        label: 'Suppliers',
        route: '/suppliers',
        icon: Truck,
        permission: Permission.SuppliersRead,
      },
    ],
  },
  {
    title: 'Inventory',
    items: [
      {
        label: 'Warehouses',
        route: '/warehouses',
        icon: Warehouse,
        permission: Permission.WarehousesRead,
      },
      {
        label: 'Stock on hand',
        route: '/inventory',
        icon: Boxes,
        permission: Permission.InventoryRead,
        exact: true,
      },
      {
        label: 'Stock movements',
        route: '/inventory/movements',
        icon: ArrowLeftRight,
        permission: Permission.InventoryRead,
      },
    ],
  },
  {
    title: 'Purchasing',
    items: [
      {
        label: 'Purchase orders',
        route: '/purchasing/orders',
        icon: ClipboardList,
        permission: Permission.PurchasingRead,
      },
      {
        label: 'Goods receipts',
        route: '/purchasing/receipts',
        icon: PackageCheck,
        permission: Permission.PurchasingRead,
      },
    ],
  },
  {
    title: 'Sales',
    items: [
      {
        label: 'Customers',
        route: '/customers',
        icon: Building2,
        permission: Permission.CustomersRead,
      },
      {
        label: 'Sales orders',
        route: '/sales/orders',
        icon: ShoppingCart,
        permission: Permission.SalesRead,
      },
    ],
  },
  {
    title: 'Administration',
    items: [
      { label: 'Users', route: '/admin/users', icon: Users, permission: Permission.UsersManage },
      {
        label: 'Roles',
        route: '/admin/roles',
        icon: ShieldCheck,
        permission: Permission.RolesRead,
      },
      {
        label: 'Organization',
        route: '/admin/organization',
        icon: Building2,
        permission: Permission.OrganizationManage,
      },
      {
        label: 'Audit log',
        route: '/admin/audit',
        icon: FileClock,
        permission: Permission.AuditRead,
      },
    ],
  },
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, LucideAngularModule],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.css',
})
export class ShellComponent {
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);
  readonly breadcrumbs = inject(BreadcrumbService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly icons = { Menu, X, Sun, Moon, ChevronDown, ChevronRight, LogOut, User };
  readonly sidebarOpen = signal(false);
  readonly userMenuOpen = signal(false);
  readonly switching = signal(false);

  readonly navigation = computed(() =>
    NAVIGATION.map((section) => ({
      ...section,
      items: section.items.filter((item) => this.auth.hasPermission(item.permission)),
    })).filter((section) => section.items.length > 0),
  );

  readonly initials = computed(() => {
    const name = this.auth.currentUser()?.user.fullName ?? '';
    return (
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join('') || '?'
    );
  });

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      this.sidebarOpen.set(false);
      this.userMenuOpen.set(false);
    });
  }

  async switchOrganization(organizationId: string): Promise<void> {
    if (organizationId === this.auth.activeOrganization()?.id) return;
    this.switching.set(true);
    try {
      await this.auth.switchOrganization(organizationId);
      this.toast.success(`Switched to ${this.auth.activeOrganization()?.name}`);
      await this.router.navigateByUrl('/dashboard');
    } catch (error) {
      this.toast.error(ApiError.from(error).message);
    } finally {
      this.switching.set(false);
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => undefined);
    await this.router.navigate(['/login']);
    this.toast.info('You have been signed out.');
  }

  @HostListener('document:click', ['$event'])
  closeMenus(event: MouseEvent): void {
    const menu = this.host.nativeElement.querySelector('.user-menu');
    if (menu && !menu.contains(event.target as Node)) this.userMenuOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.userMenuOpen.set(false);
    this.sidebarOpen.set(false);
  }
}
