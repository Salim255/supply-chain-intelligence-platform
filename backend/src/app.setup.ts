import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { GlobalExceptionFilter } from './common/http/http-exception.filter';
import { SESSION_COOKIE } from './common/auth/cookies';
import type { AppConfig } from './config/app-config';

export const API_PREFIX = 'api/v1';

/** HTTP pipeline shared by main.ts and the integration tests. */
export function configureApp(app: INestApplication, config: AppConfig): void {
  app.setGlobalPrefix(API_PREFIX);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
  // The Angular dev server proxies /api, so the browser sees a single origin.
  // CORS is only opened for the local dev server origin as a fallback.
  app.enableCors({
    origin: [`http://localhost:${config.FRONTEND_PORT}`, `http://127.0.0.1:${config.FRONTEND_PORT}`],
    credentials: true,
  });
  const http = app.getHttpAdapter().getInstance() as { set?: (k: string, v: unknown) => void };
  http.set?.('trust proxy', 'loopback');

  if (config.SWAGGER_ENABLED) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Supply Chain & Inventory Intelligence Platform API')
        .setDescription(
          'REST API v1. Authenticate with POST /auth/login (session cookie). State-changing requests require the ' +
            'X-XSRF-TOKEN header matching the XSRF-TOKEN cookie.',
        )
        .setVersion('0.1.0')
        .addCookieAuth(SESSION_COOKIE)
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document, { jsonDocumentUrl: 'api/docs-json' });
  }
}
