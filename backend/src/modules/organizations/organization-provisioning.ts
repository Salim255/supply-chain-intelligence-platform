import { EntityManager } from 'typeorm';
import { ValidationError } from '../../common/errors/domain-errors';
import { OrganizationEntity } from './persistence/organization.entity';

export interface ProvisionOrganizationInput {
  code: string;
  name: string;
  baseCurrency: string;
  isSynthetic?: boolean;
}

/** Default units of measure created for every new organization (integer quantities in V0.1). */
export const DEFAULT_UNITS_OF_MEASURE: ReadonlyArray<{ code: string; name: string }> = [
  { code: 'EA', name: 'Each' },
  { code: 'BOX', name: 'Box' },
  { code: 'PACK', name: 'Pack' },
  { code: 'CASE', name: 'Case' },
  { code: 'PAL', name: 'Pallet' },
];

/** Create an organization and its reference data inside the caller's transaction. */
export async function provisionOrganization(
  manager: EntityManager,
  input: ProvisionOrganizationInput,
): Promise<OrganizationEntity> {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code)) {
    throw new ValidationError('Organization code must be 2–32 characters: A–Z, 0–9, "-" or "_"');
  }
  const currency = input.baseCurrency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new ValidationError('Base currency must be an ISO 4217 code');
  const inserted = await manager.insert(OrganizationEntity, {
    code,
    name: input.name.trim(),
    baseCurrency: currency,
    status: 'active',
    isSynthetic: input.isSynthetic ?? false,
  });
  const id = (inserted.identifiers[0] as { id: string }).id;
  for (const uom of DEFAULT_UNITS_OF_MEASURE) {
    await manager.query(`INSERT INTO units_of_measure (organization_id, code, name) VALUES ($1, $2, $3)`, [
      id,
      uom.code,
      uom.name,
    ]);
  }
  return manager.findOneOrFail(OrganizationEntity, { where: { id } });
}
