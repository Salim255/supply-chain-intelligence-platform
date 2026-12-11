import { IdentitySchema1700000000001 } from './1700000000001-IdentitySchema';
import { CatalogSuppliersWarehouses1700000000002 } from './1700000000002-CatalogSuppliersWarehouses';
import { InventoryPurchasing1700000000003 } from './1700000000003-InventoryPurchasing';
import { CustomersSales1700000000004 } from './1700000000004-CustomersSales';
import { AuthenticationSecurity1700000000005 } from './1700000000005-AuthenticationSecurity';

/** Ordered list of schema migrations. */
export const MIGRATIONS = [
  IdentitySchema1700000000001,
  CatalogSuppliersWarehouses1700000000002,
  InventoryPurchasing1700000000003,
  CustomersSales1700000000004,
  AuthenticationSecurity1700000000005,
];
