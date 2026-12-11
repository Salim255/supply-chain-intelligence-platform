/**
 * Storage location hierarchy rules (pure domain logic, no framework imports).
 *
 * Locations form a tree inside one warehouse: zone > aisle > rack > shelf > bin.
 * A location may not become its own ancestor, and the tree depth is bounded.
 */
export const MAX_LOCATION_DEPTH = 8;

export interface LocationNode {
  id: string;
  parentId: string | null;
}

export type HierarchyViolation = 'self_parent' | 'cycle' | 'parent_not_found' | 'too_deep';

/**
 * Validate assigning `parentId` to the location `locationId` (null for a new location).
 * Returns null when valid, otherwise the violated rule.
 */
export function checkParentAssignment(
  locationId: string | null,
  parentId: string | null,
  nodes: readonly LocationNode[],
): HierarchyViolation | null {
  if (parentId === null) return null;
  if (locationId !== null && parentId === locationId) return 'self_parent';
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (!byId.has(parentId)) return 'parent_not_found';

  // Walk up from the proposed parent. Reaching the location itself means a cycle.
  let depth = 1;
  let current: string | null = parentId;
  const seen = new Set<string>();
  while (current !== null) {
    if (current === locationId) return 'cycle';
    if (seen.has(current)) return 'cycle'; // defensive: existing data already cyclic
    seen.add(current);
    depth += 1;
    current = byId.get(current)?.parentId ?? null;
  }

  // Depth of the deepest descendant of the moved location must also fit.
  const subtreeHeight = locationId === null ? 0 : heightBelow(locationId, nodes);
  return depth + subtreeHeight > MAX_LOCATION_DEPTH ? 'too_deep' : null;
}

function heightBelow(id: string, nodes: readonly LocationNode[]): number {
  const children = nodes.filter((n) => n.parentId === id);
  if (children.length === 0) return 0;
  return 1 + Math.max(...children.map((c) => heightBelow(c.id, nodes)));
}

export const HIERARCHY_MESSAGES: Record<HierarchyViolation, string> = {
  self_parent: 'A location cannot be its own parent',
  cycle: 'This parent would create a circular location hierarchy',
  parent_not_found: 'The parent location must belong to the same warehouse',
  too_deep: `Location hierarchies are limited to ${MAX_LOCATION_DEPTH} levels`,
};

/** Build "ZONE-A / AISLE-01 / BIN-03" style paths for display. */
export function buildPaths<T extends LocationNode & { code: string }>(
  nodes: readonly T[],
): Map<string, string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string>();
  const pathOf = (node: T, guard = 0): string => {
    const cached = cache.get(node.id);
    if (cached) return cached;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    const path =
      parent && guard < MAX_LOCATION_DEPTH * 2 ? `${pathOf(parent, guard + 1)} / ${node.code}` : node.code;
    cache.set(node.id, path);
    return path;
  };
  nodes.forEach((n) => pathOf(n));
  return cache;
}
