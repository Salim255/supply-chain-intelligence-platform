import { Global, Module } from '@nestjs/common';
import { AuthzAccessModule } from './authz_access/authz-access.module';
import { AuthzPoliciesModule } from './authz_policies/authz-policies.module';
import { AuthzRolesModule } from './authz_roles/authz-roles.module';

/**
 * Authorization, separate from authentication: permissions, access decisions,
 * tenant context, role-assignment rules and organization security policies.
 * Global so that business modules and identity can use the resolver and the
 * role guard without import chains; it depends on no authentication actor.
 */
@Global()
@Module({
  imports: [AuthzAccessModule, AuthzRolesModule, AuthzPoliciesModule],
  exports: [AuthzAccessModule, AuthzRolesModule, AuthzPoliciesModule],
})
export class AuthorizationModule {}
