import { Module } from '@nestjs/common';
import { ACCESS_PROVIDERS } from './dependencies/access.providers';
import { PERMISSION_RESOLVER } from './services/interfaces/permission-resolver.interface';

@Module({ providers: ACCESS_PROVIDERS, exports: [PERMISSION_RESOLVER] })
export class AuthzAccessModule {}
