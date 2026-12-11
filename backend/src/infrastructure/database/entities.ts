import { AuditEventEntity } from '../../modules/audit/persistence/audit-event.entity';
import { SessionEntity } from '../../modules/authentication/persistence/session.entity';
import {
  MemberRoleEntity,
  OrganizationMemberEntity,
  PermissionEntity,
  RoleEntity,
  RolePermissionEntity,
  UserEntity,
  UserPreferenceEntity,
  UserProfileEntity,
} from '../../modules/identity/persistence/identity.entities';
import { OrganizationEntity } from '../../modules/organizations/persistence/organization.entity';

/** Explicit entity registry (no globs: works identically under ts-node, Jest and compiled JS). */
export const ENTITIES = [
  OrganizationEntity,
  UserEntity,
  UserProfileEntity,
  UserPreferenceEntity,
  OrganizationMemberEntity,
  PermissionEntity,
  RoleEntity,
  RolePermissionEntity,
  MemberRoleEntity,
  SessionEntity,
  AuditEventEntity,
];
