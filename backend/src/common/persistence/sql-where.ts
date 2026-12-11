/**
 * Builds a parameterised WHERE clause. Conditions use `?` placeholders that are
 * numbered ($1, $2, ...) in the order they are added; values never enter the SQL text.
 */
export class SqlWhere {
  readonly params: unknown[] = [];
  private readonly parts: string[] = [];

  constructor(condition: string, ...values: unknown[]) {
    this.and(condition, ...values);
  }

  and(condition: string, ...values: unknown[]): this {
    let i = 0;
    const sql = condition.replace(/\?/g, () => this.param(values[i++]));
    if (i !== values.length) throw new Error('SqlWhere: placeholder/value count mismatch');
    this.parts.push(`(${sql})`);
    return this;
  }

  /** Add the condition only when `value` is not undefined/null/empty. */
  andIf(value: unknown, condition: string, ...values: unknown[]): this {
    return value === undefined || value === null || value === '' ? this : this.and(condition, ...values);
  }

  /** Register an extra parameter (e.g. for LIMIT) and return its placeholder. */
  param(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }

  get sql(): string {
    return this.parts.join(' AND ');
  }
}

/** Recursive CTE yielding `location_paths(id, path)` ("ZONE-A / A-01") for organization `$1`. */
export const LOCATION_PATHS_CTE = `
  location_paths AS (
    SELECT id, code::text AS path FROM storage_locations WHERE organization_id = $1 AND parent_id IS NULL
    UNION ALL
    SELECT l.id, p.path || ' / ' || l.code FROM storage_locations l JOIN location_paths p ON l.parent_id = p.id
  )`;
