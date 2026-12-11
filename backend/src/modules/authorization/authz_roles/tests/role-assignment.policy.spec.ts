import { rolesBeyondGrantor } from '../policies/role-assignment.policy';

describe('role assignment policy', () => {
  const analyst = { code: 'read_only_analyst', permissions: ['products.read', 'inventory.read'] };
  const manager = { code: 'inventory_manager', permissions: ['inventory.read', 'inventory.adjust'] };

  it('allows roles whose permissions the grantor holds', () => {
    expect(rolesBeyondGrantor(new Set(['products.read', 'inventory.read', 'users.manage']), [analyst])).toEqual([]);
  });

  it('rejects roles carrying a permission the grantor lacks', () => {
    expect(rolesBeyondGrantor(new Set(['inventory.read', 'users.manage']), [analyst, manager])).toEqual([
      'read_only_analyst',
      'inventory_manager',
    ]);
  });
});
