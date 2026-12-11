import { buildPaths, checkParentAssignment, LocationNode, MAX_LOCATION_DEPTH } from './location-hierarchy';

describe('storage location hierarchy', () => {
  // ZONE <- AISLE <- SHELF <- BIN
  const nodes: LocationNode[] = [
    { id: 'zone', parentId: null },
    { id: 'aisle', parentId: 'zone' },
    { id: 'shelf', parentId: 'aisle' },
    { id: 'bin', parentId: 'shelf' },
    { id: 'other', parentId: null },
  ];

  it('accepts a root location and a valid parent', () => {
    expect(checkParentAssignment(null, null, nodes)).toBeNull();
    expect(checkParentAssignment(null, 'bin', nodes)).toBeNull();
    expect(checkParentAssignment('other', 'shelf', nodes)).toBeNull();
  });

  it('rejects a location as its own parent', () => {
    expect(checkParentAssignment('aisle', 'aisle', nodes)).toBe('self_parent');
  });

  it('rejects circular relationships (moving a node under its own descendant)', () => {
    expect(checkParentAssignment('zone', 'bin', nodes)).toBe('cycle');
    expect(checkParentAssignment('aisle', 'shelf', nodes)).toBe('cycle');
  });

  it('rejects parents outside the warehouse', () => {
    expect(checkParentAssignment(null, 'unknown', nodes)).toBe('parent_not_found');
  });

  it('limits the hierarchy depth, including the moved subtree', () => {
    const chain: LocationNode[] = Array.from({ length: MAX_LOCATION_DEPTH }, (_, i) => ({
      id: `l${i}`,
      parentId: i === 0 ? null : `l${i - 1}`,
    }));
    expect(checkParentAssignment(null, `l${MAX_LOCATION_DEPTH - 2}`, chain)).toBeNull();
    expect(checkParentAssignment(null, `l${MAX_LOCATION_DEPTH - 1}`, chain)).toBe('too_deep');
    expect(checkParentAssignment('zone', 'l7', [...chain, ...nodes])).toBe('too_deep');
  });

  it('builds readable paths', () => {
    const paths = buildPaths(nodes.map((n) => ({ ...n, code: n.id.toUpperCase() })));
    expect(paths.get('bin')).toBe('ZONE / AISLE / SHELF / BIN');
  });
});
