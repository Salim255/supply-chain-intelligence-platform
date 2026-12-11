import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { pageOffset, Page, toPage } from '../../common/pagination/pagination';
import { AuditQueryDto } from './audit.dto';

export interface AuditEntry {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  summary?: string;
  /** Must never contain passwords, tokens or hashes. */
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

export interface AuditEventView {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string | null;
  metadata: Record<string, unknown>;
  actorUserId: string | null;
  actorEmail: string | null;
  ip: string | null;
  occurredAt: string;
}

const FORBIDDEN_METADATA_KEYS = /password|token|hash|secret/i;

/** Append-only audit trail. Pass the transaction's EntityManager to make the record atomic with the change. */
@Injectable()
export class AuditService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async record(entry: AuditEntry, manager: EntityManager = this.dataSource.manager): Promise<void> {
    const metadata = entry.metadata ?? {};
    for (const key of Object.keys(metadata)) {
      if (FORBIDDEN_METADATA_KEYS.test(key)) {
        throw new Error(`Audit metadata key "${key}" is not allowed`);
      }
    }
    await manager.query(
      `INSERT INTO audit_events (organization_id, actor_user_id, action, entity_type, entity_id, summary, metadata, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [
        entry.organizationId ?? null,
        entry.actorUserId ?? null,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        entry.summary?.slice(0, 300) ?? null,
        JSON.stringify(metadata),
        entry.ip?.slice(0, 64) ?? null,
      ],
    );
  }

  async list(organizationId: string, query: AuditQueryDto): Promise<Page<AuditEventView>> {
    const qb = this.dataSource
      .createQueryBuilder()
      .from('audit_events', 'a')
      .leftJoin('users', 'u', 'u.id = a.actor_user_id')
      .where('a.organization_id = :organizationId', { organizationId });
    if (query.action) qb.andWhere('a.action = :action', { action: query.action });
    if (query.entityType) qb.andWhere('a.entity_type = :entityType', { entityType: query.entityType });
    if (query.search) {
      qb.andWhere('(a.summary ILIKE :s OR u.email ILIKE :s)', { s: `%${query.search.trim()}%` });
    }
    const total = await qb.clone().select('COUNT(*)', 'count').getRawOne<{ count: string }>();
    const rows = await qb
      .select([
        'a.id AS id',
        'a.action AS action',
        'a.entity_type AS "entityType"',
        'a.entity_id AS "entityId"',
        'a.summary AS summary',
        'a.metadata AS metadata',
        'a.actor_user_id AS "actorUserId"',
        'u.email AS "actorEmail"',
        'a.ip AS ip',
        'a.occurred_at AS "occurredAt"',
      ])
      .orderBy('a.occurred_at', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .offset(pageOffset(query))
      .limit(query.pageSize)
      .getRawMany<AuditEventView & { occurredAt: Date }>();
    return toPage(
      rows.map((r) => ({ ...r, id: String(r.id), occurredAt: new Date(r.occurredAt).toISOString() })),
      Number(total?.count ?? 0),
      query,
    );
  }
}
