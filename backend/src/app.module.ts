import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';

import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { LoggerMiddleware } from './interceptor/logger.middleware';

import { ConfigModule } from './modules/config/config.module';
import { ConfigService } from './modules/config/config.service';
import { DrizzleModule } from './modules/drizzle/drizzle.module';
import { QueueModule } from './modules/queue/queue.module';
import { S3Module } from './modules/s3/s3.module';
import { UsageModule } from './modules/usage/usage.module';
import { AgentsModule } from './modules/agents/agents.module';
import { CostModule } from './modules/cost/cost.module';
import { ConsoleModule } from './modules/console/console.module';
import { BrakeModule } from './modules/brake/brake.module';
import { BuyerModule } from './modules/buyer/buyer';
import { ForecastModule } from './modules/forecast/forecast.controller';
import { ApiKeyGuard } from './auth/api-key.guard';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: () => [
        {
          ttl: 60000,
          limit: 10000,
        },
      ],
    }),
    ConfigModule,
    QueueModule,
    DrizzleModule,
    UsageModule,
    AgentsModule,
    CostModule,
    ConsoleModule,
    BrakeModule,
    BuyerModule,
    ForecastModule,
    S3Module,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ApiKeyGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(LoggerMiddleware)
      .forRoutes({ path: '(*)', method: RequestMethod.ALL });
  }
}
