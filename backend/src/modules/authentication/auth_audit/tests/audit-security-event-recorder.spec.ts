import type { AuditEntry, AuditService } from '../../../audit/audit.service';
import { AuditSecurityEventRecorder } from '../services/implementations/audit-security-event-recorder';

describe('AuditSecurityEventRecorder', () => {
  const recorded: AuditEntry[] = [];
  const audit = { record: (e: AuditEntry) => (recorded.push(e), Promise.resolve()) } as unknown as AuditService;
  const recorder = new AuditSecurityEventRecorder(audit);

  beforeEach(() => (recorded.length = 0));

  it('writes auth.<type> with the subject as entity', async () => {
    await recorder.record({ type: 'login', userId: 'u1', sessionId: 's1', ip: '127.0.0.1' });
    expect(recorded[0]).toMatchObject({
      action: 'auth.login',
      actorUserId: 'u1',
      entityType: 'user',
      entityId: 'u1',
      metadata: { sessionId: 's1' },
    });
  });

  it.each(['password', 'resetToken', 'totpCode', 'recoveryCode', 'secret', 'csrf'])(
    'refuses metadata key %s',
    async (key) => {
      await expect(recorder.record({ type: 'login', metadata: { [key]: 'x' } })).rejects.toThrow(/not allowed/);
      expect(recorded).toHaveLength(0);
    },
  );
});
