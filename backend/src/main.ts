declare const module: any;
import {
  GlobalExceptionFilter,
  GlobalResponseTransformer,
} from '@app/utils/response';
import {
  ClassSerializerInterceptor,
  HttpStatus,
  Logger,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { useContainer } from 'class-validator';
import { AppModule } from './app.module';
import { assertSafeKeys } from './auth/api-key';
import { corsOptions } from './config/cors.config';
import { ConfigService } from './modules/config/config.service';
import { setupSwagger } from './swagger';

async function bootstrap() {
  assertSafeKeys();
  const logger = new Logger('Server Startup');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  app.enableCors(corsOptions());

  useContainer(app.select(AppModule), { fallbackOnErrors: true });

  const configService = app.get(ConfigService);

  app.enableShutdownHooks();
  app.setGlobalPrefix('api', { exclude: ['/'] });
  app.enableVersioning({ type: VersioningType.URI });
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new GlobalResponseTransformer());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      // a field the API does not know is rejected, never stored or ignored
      whitelist: true,
      forbidNonWhitelisted: true,
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    }),
  );

  app.useBodyParser('json', { limit: '1mb' });

  // if (process.env.NODE_ENV !== 'production') {
  setupSwagger(app);
  // }

  await app.listen(configService.port, configService.host);

  logger.log(`App Started on http://${configService.host}:${configService.port}/api`);

  if (module.hot) {
    module.hot.accept();
    module.hot.dispose(() => app.close());
  }
}

void bootstrap();
