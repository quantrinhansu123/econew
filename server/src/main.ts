import 'dotenv/config';
import { DataSource } from 'typeorm';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import sharp = require('sharp');
import { AppModule } from './app.module';
import { corsOriginDelegate } from './cors.config';
import { buildHealthResponse } from './health-response';
import { createResponseCompression } from './response-compression';
import { getTrustProxyConfig } from './proxy.config';
import { VendorSettlementConflictFilter } from './vendors/vendor-settlement-conflict.filter';

async function registerHealthRoute(app: NestExpressApplication) {
  // Probe the deployed database once, without adding queries to health polling.
  const schemaReady = await app.get(DataSource).query(
    'SELECT r.created_at, r.updated_at, r.manifest_note, t.released_at, t.report_status, t.report_photos, t.reported_at FROM delivery_runs r, delivery_run_tasks t LIMIT 0',
  ).then(() => true, () => {
    Logger.error('Delivery schema missing or inaccessible. Check database migrations.');
    return false;
  });
  const express = app.getHttpAdapter().getInstance();
  express.get('/api/v1/health', (_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) => {
    res.status(200).json({ ...buildHealthResponse(), schemaReady });
  });
}

async function bootstrap() {
  sharp.cache({ memory: 16, files: 0 });
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.useGlobalFilters(new VendorSettlementConflictFilter(app.getHttpAdapter()));
  app.set('trust proxy', getTrustProxyConfig());
  app.use(createResponseCompression());
  app.enableCors({
    origin: corsOriginDelegate,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'x-api-key'],
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  await registerHealthRoute(app);
  const port = Number(process.env.PORT) || 3001;
  await app.listen(port);
  if (process.env.NODE_ENV === 'production') {
    const logger = new Logger('RuntimeMemory');
    const toMiB = (bytes: number) => Math.round(bytes / (1024 * 1024));
    setInterval(() => {
      const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage();
      logger.log(`rss_mib=${toMiB(rss)} heap_used_mib=${toMiB(heapUsed)} external_mib=${toMiB(external)} buffers_mib=${toMiB(arrayBuffers)}`);
    }, 60_000).unref();
  }
  console.log(`API listening on http://127.0.0.1:${port}/api/v1 (health: http://127.0.0.1:${port}/api/v1/health)`);
}

void bootstrap();
