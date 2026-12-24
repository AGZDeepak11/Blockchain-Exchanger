import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  const configService = app.get(ConfigService);
  const cloudPort = configService.get<unknown>('PORT');
  const host = configService.get<string>('API_HOST') ?? (cloudPort ? '0.0.0.0' : '127.0.0.1');
  const rawPort = Number(cloudPort ?? configService.get<unknown>('API_PORT'));
  const port = Number.isInteger(rawPort) && rawPort > 0 ? rawPort : 4000;
  const prefix = configService.get<string>('API_PREFIX') ?? 'api/v1';
  const corsOriginsRaw =
    configService.get<string>('CORS_ORIGINS') ??
    'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174';

  app.use(compression({ threshold: 1024 }));
  app.use(
    helmet({
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    }),
  );
  app.enableCors({
    origin: corsOriginsRaw.split(',').map((origin) => origin.trim()).filter(Boolean),
    credentials: true,
  });

  app.setGlobalPrefix(prefix);

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Exchanger API')
    .setDescription('Centralized Spot Exchange Backend API (Simulation / Paper Trading MVP)')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  const server = await app.listen(port, host);
  if (typeof server?.keepAliveTimeout === 'number') {
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;
  }
  logger.log(`Exchanger API listening on http://${host}:${port}/${prefix}`);
  logger.log(`Swagger OpenAPI docs available at http://${host}:${port}/api/docs`);
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap Exchanger API:', err);
  process.exit(1);
});
