import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, validateEnvironment } from './app-config';
import { loadEnvFile } from './load-env';

@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: () => {
        loadEnvFile();
        return validateEnvironment(process.env);
      },
    },
  ],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
