import { Global, Module } from '@nestjs/common';
import { SECURITY_EVENT_RECORDER } from '../auth_shared/contracts/security-event-recorder.contract';
import { AUTH_AUDIT_PROVIDERS } from './dependencies/auth-audit.providers';

/**
 * Global so the authorization guard can record denials through the contract
 * token without importing authentication (keeps the dependency one-way).
 */
@Global()
@Module({ providers: AUTH_AUDIT_PROVIDERS, exports: [SECURITY_EVENT_RECORDER] })
export class AuthAuditModule {}
