import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { APP_CONFIG, AppConfig } from '../../../../../config/app-config';
import { RateLimitedError } from '../../../../../common/errors/domain-errors';
import { CLOCK, type Clock } from '../../../auth_shared/contracts/clock.contract';
import { TOKEN_HASHER, type TokenHasher } from '../../../auth_shared/contracts/token-hasher.contract';
import { AttemptKind, attemptRule } from '../../constants/attempt-rules';
import { retryAfterSeconds, ScopeStats } from '../../policies/attempt-policy';
import type { AttemptLimiter } from '../interfaces/attempt-limiter.interface';

interface StatsRow {
  pair_failures: string;
  pair_last: Date | null;
  subject_failures: string;
  subject_last: Date | null;
  ip_failures: string;
  ip_last: Date | null;
}

@Injectable()
export class PostgresAttemptLimiter implements AttemptLimiter {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(TOKEN_HASHER) private readonly hasher: TokenHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private subjectHash(subject: string | null): string | null {
    return subject === null ? null : this.hasher.hash(`attempt-subject:${subject}`);
  }

  private rule(kind: AttemptKind) {
    return attemptRule(kind, this.config.LOGIN_MAX_FAILED_ATTEMPTS, this.config.LOGIN_LOCK_MINUTES * 60);
  }

  async assertAllowed(kind: AttemptKind, subject: string | null, ip?: string): Promise<void> {
    const rule = this.rule(kind);
    const subjectHash = this.subjectHash(subject);
    // Failures of this subject count only after its most recent success; IP-wide failures always count.
    const [row] = await this.dataSource.query<StatsRow[]>(
      `WITH last_success AS (
         SELECT max(occurred_at) AS at FROM authentication_attempts
          WHERE kind = $1 AND subject_hash = $2 AND succeeded
       ), failures AS (
         SELECT a.subject_hash, a.ip, a.occurred_at
           FROM authentication_attempts a
          WHERE a.kind = $1 AND NOT a.succeeded
            AND a.occurred_at > now() - make_interval(secs => $4)
            AND (a.subject_hash = $2 OR a.ip = $3)
       )
       SELECT
         count(*) FILTER (WHERE subject_hash = $2 AND ip = $3
                            AND occurred_at > COALESCE((SELECT at FROM last_success), '-infinity')) AS pair_failures,
         max(occurred_at) FILTER (WHERE subject_hash = $2 AND ip = $3) AS pair_last,
         count(*) FILTER (WHERE subject_hash = $2
                            AND occurred_at > COALESCE((SELECT at FROM last_success), '-infinity')) AS subject_failures,
         max(occurred_at) FILTER (WHERE subject_hash = $2) AS subject_last,
         count(*) FILTER (WHERE ip = $3) AS ip_failures,
         max(occurred_at) FILTER (WHERE ip = $3) AS ip_last
       FROM failures`,
      [kind, subjectHash, ip ?? null, rule.windowSeconds],
    );
    const now = this.clock.now();
    const stats = (failures: string, last: Date | null): ScopeStats => ({
      failures: Number(failures),
      lastFailureAt: last ? new Date(last) : null,
    });
    const waits = [
      rule.pair && subjectHash && ip
        ? retryAfterSeconds(stats(row.pair_failures, row.pair_last), rule.pair, rule.maxDelaySeconds, now)
        : 0,
      rule.subject && subjectHash
        ? retryAfterSeconds(stats(row.subject_failures, row.subject_last), rule.subject, rule.maxDelaySeconds, now)
        : 0,
      rule.ip && ip ? retryAfterSeconds(stats(row.ip_failures, row.ip_last), rule.ip, rule.maxDelaySeconds, now) : 0,
    ];
    const wait = Math.max(...waits);
    if (wait > 0) throw new RateLimitedError('Too many attempts. Please wait and try again.', wait);
  }

  private async insert(kind: AttemptKind, subject: string | null, ip: string | undefined, succeeded: boolean) {
    await this.dataSource.query(
      `INSERT INTO authentication_attempts (kind, subject_hash, ip, succeeded) VALUES ($1, $2, $3, $4)`,
      [kind, this.subjectHash(subject), ip?.slice(0, 64) ?? null, succeeded],
    );
  }

  recordFailure(kind: AttemptKind, subject: string | null, ip?: string): Promise<void> {
    return this.insert(kind, subject, ip, false);
  }

  recordSuccess(kind: AttemptKind, subject: string | null, ip?: string): Promise<void> {
    return this.insert(kind, subject, ip, true);
  }
}
