import { Module } from '@nestjs/common';
import { ROLES_PROVIDERS } from './dependencies/roles.providers';
import { ROLE_ASSIGNMENT_GUARD } from './services/interfaces/role-assignment-guard.interface';

@Module({ providers: ROLES_PROVIDERS, exports: [ROLE_ASSIGNMENT_GUARD] })
export class AuthzRolesModule {}
