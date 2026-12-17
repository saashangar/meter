import { BullModule } from '@nestjs/bull';
import { Global, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { requireEnv, requirePort } from '../../env';
import { QueueService } from './queue.service';
import { UsageModule } from '../usage/usage.module';
import { BillingProcessor, ReportProcessor } from './queue.processor';

@Global()
@Module({
  imports: [
    BullModule.forRoot({
      redis: {
        host: requireEnv('REDIS_HOST'),
        port: requirePort('REDIS_PORT'),
      },
    }),
    BullModule.registerQueue(
      {
        name: 'usage-reports',
      },
      {
        name: 'billing-jobs',
      },
      // Remove domain-management if not needed
    ),
    UsageModule,
  ],
  providers: [
    {
      provide: 'REDIS_CLIENT',
      useFactory: () => {
        return new Redis({
          host: requireEnv('REDIS_HOST'),
          port: requirePort('REDIS_PORT'),
        });
      },
    },
    QueueService,
    ReportProcessor,
    BillingProcessor,
  ],
  exports: [QueueService, 'REDIS_CLIENT'],
})
export class QueueModule {}
