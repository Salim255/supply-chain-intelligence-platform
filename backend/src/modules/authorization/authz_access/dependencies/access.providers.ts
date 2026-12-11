import type { Provider } from '@nestjs/common';
import { PERMISSION_RESOLVER } from '../services/interfaces/permission-resolver.interface';
import { PostgresPermissionResolver } from '../services/implementations/postgres-permission-resolver';

export const ACCESS_PROVIDERS: Provider[] = [{ provide: PERMISSION_RESOLVER, useClass: PostgresPermissionResolver }];
