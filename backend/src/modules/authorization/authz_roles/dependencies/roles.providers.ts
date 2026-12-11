import type { Provider } from '@nestjs/common';
import { ROLE_ASSIGNMENT_GUARD } from '../services/interfaces/role-assignment-guard.interface';
import { RoleAssignmentGuardService } from '../services/implementations/role-assignment-guard.service';

export const ROLES_PROVIDERS: Provider[] = [{ provide: ROLE_ASSIGNMENT_GUARD, useClass: RoleAssignmentGuardService }];
