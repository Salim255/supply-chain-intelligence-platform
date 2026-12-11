import type { Provider } from '@nestjs/common';
import { SECURITY_EVENT_RECORDER } from '../../auth_shared/contracts/security-event-recorder.contract';
import { AuditSecurityEventRecorder } from '../services/implementations/audit-security-event-recorder';

export const AUTH_AUDIT_PROVIDERS: Provider[] = [{ provide: SECURITY_EVENT_RECORDER, useClass: AuditSecurityEventRecorder }];
