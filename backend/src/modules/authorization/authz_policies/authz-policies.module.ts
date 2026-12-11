import { Module } from '@nestjs/common';
import { SecurityPolicyController } from './controllers/security-policy.controller';
import { SecurityPolicyRepository } from './repositories/security-policy.repository';
import { SecurityPolicyService } from './services/security-policy.service';

@Module({
  controllers: [SecurityPolicyController],
  providers: [SecurityPolicyRepository, SecurityPolicyService],
  exports: [SecurityPolicyRepository],
})
export class AuthzPoliciesModule {}
