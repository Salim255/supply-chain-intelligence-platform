import { EntityManager } from 'typeorm';
import { BusinessRuleError, ConflictError, ValidationError } from '../../../common/errors/domain-errors';
import { normalizeEmail, passwordPolicyViolations } from '../domain/password-policy';
import {
  MemberRoleEntity,
  OrganizationMemberEntity,
  RoleEntity,
  UserEntity,
  UserPreferenceEntity,
  UserProfileEntity,
} from '../persistence/identity.entities';
import type { PasswordHasher } from './password-hasher';

export interface ProvisionUserInput {
  organizationId: string;
  email: string;
  fullName: string;
  jobTitle?: string;
  password?: string;
  roleCodes: string[];
  assignedBy?: string | null;
}

export interface ProvisionUserResult {
  userId: string;
  memberId: string;
  createdAccount: boolean;
}

/** Resolve role codes usable inside an organization (system roles or the organization's own roles). */
export async function resolveRoles(
  manager: EntityManager,
  organizationId: string,
  roleCodes: string[],
): Promise<RoleEntity[]> {
  const unique = [...new Set(roleCodes)];
  const roles = await manager
    .getRepository(RoleEntity)
    .createQueryBuilder('r')
    .where('r.code IN (:...codes)', { codes: unique })
    .andWhere('(r.organization_id IS NULL OR r.organization_id = :organizationId)', { organizationId })
    .getMany();
  const missing = unique.filter((c) => !roles.some((r) => r.code === c));
  if (missing.length > 0) throw new ValidationError(`Unknown role(s): ${missing.join(', ')}`, { missing });
  return roles;
}

/**
 * Create a user account (or reuse an existing one) and make it a member of the
 * organization with the given roles. Runs inside the caller's transaction.
 * Used by the admin API and by the development bootstrap command.
 */
export async function provisionUser(
  manager: EntityManager,
  hasher: PasswordHasher,
  input: ProvisionUserInput,
): Promise<ProvisionUserResult> {
  const email = normalizeEmail(input.email);
  const roles = await resolveRoles(manager, input.organizationId, input.roleCodes);
  let user = await manager.findOne(UserEntity, { where: { email } });
  let createdAccount = false;

  if (!user) {
    if (!input.password) throw new ValidationError('An initial password is required for a new account');
    const problems = passwordPolicyViolations(input.password, email);
    if (problems.length > 0) throw new ValidationError(problems.join('. '), { problems });
    const passwordHash = await hasher.hash(input.password);
    const inserted = await manager.insert(UserEntity, {
      email,
      passwordHash,
      status: 'active',
      failedLoginCount: 0,
      passwordChangedAt: new Date(),
    });
    const userId = (inserted.identifiers[0] as { id: string }).id;
    await manager.insert(UserProfileEntity, {
      userId,
      fullName: input.fullName.trim(),
      jobTitle: input.jobTitle?.trim() || null,
    });
    await manager.insert(UserPreferenceEntity, {
      userId,
      theme: 'system',
      pageSize: 25,
      defaultOrganizationId: input.organizationId,
    });
    user = await manager.findOneOrFail(UserEntity, { where: { id: userId } });
    createdAccount = true;
  } else if (input.password) {
    throw new BusinessRuleError(
      'An account with this email already exists; omit the password to add it to this organization',
    );
  }

  const existing = await manager.findOne(OrganizationMemberEntity, {
    where: { organizationId: input.organizationId, userId: user.id },
  });
  if (existing) throw new ConflictError('This user is already a member of the organization');

  const member = await manager.insert(OrganizationMemberEntity, {
    organizationId: input.organizationId,
    userId: user.id,
    status: 'active',
  });
  const memberId = (member.identifiers[0] as { id: string }).id;
  await manager.insert(
    MemberRoleEntity,
    roles.map((r) => ({ memberId, roleId: r.id, assignedBy: input.assignedBy ?? null })),
  );
  return { userId: user.id, memberId, createdAccount };
}
