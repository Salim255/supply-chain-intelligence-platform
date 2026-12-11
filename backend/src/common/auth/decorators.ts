/** Stable import path for business modules; access decorators are owned by authorization/authz_access. */
export {
  Authenticated,
  CurrentAuth,
  Public,
  RequirePermissions,
  Tenant,
} from '../../modules/authorization/authz_access/decorators/access.decorators';
export { IS_PUBLIC_KEY, PERMISSIONS_KEY } from '../../modules/authorization/authz_shared';
