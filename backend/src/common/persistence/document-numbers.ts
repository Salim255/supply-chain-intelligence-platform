import { EntityManager } from 'typeorm';
import { returningRows } from './query-result';

export type DocumentType = 'purchase_order' | 'goods_receipt' | 'sales_order';

const PREFIX: Record<DocumentType, string> = {
  purchase_order: 'PO',
  goods_receipt: 'GR',
  sales_order: 'SO',
};

/**
 * Allocate the next gap-free document number for an organization, e.g. PO-000042.
 * Must run inside the transaction that creates the document: the sequence row
 * stays locked until commit, and a rollback releases the number.
 */
export async function nextDocumentNumber(
  m: EntityManager,
  organizationId: string,
  type: DocumentType,
): Promise<string> {
  const result: unknown = await m.query(
    `INSERT INTO document_sequences (organization_id, document_type, next_value)
     VALUES ($1, $2, 2)
     ON CONFLICT (organization_id, document_type)
     DO UPDATE SET next_value = document_sequences.next_value + 1
     RETURNING next_value - 1 AS value`,
    [organizationId, type],
  );
  const [row] = returningRows<{ value: string }>(result);
  return `${PREFIX[type]}-${String(row.value).padStart(6, '0')}`;
}
