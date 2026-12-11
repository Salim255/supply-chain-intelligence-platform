/**
 * TypeORM's PostgreSQL driver returns `[rows, affectedCount]` for
 * UPDATE/DELETE ... RETURNING but plain `rows` for SELECT/INSERT. Normalise.
 */
export function returningRows<T>(result: unknown): T[] {
  if (
    Array.isArray(result) &&
    result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
  ) {
    return result[0] as T[];
  }
  return (result as T[]) ?? [];
}
