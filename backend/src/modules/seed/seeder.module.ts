import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { requireEnv, requirePort } from '../../env';
import { BrakeModule } from '../brake/brake.module';
import { HooksModule } from '../hooks/hooks.module';
import { ConfigModule } from '../config/config.module';
import { DrizzleModule } from '../drizzle/drizzle.module';
import { CustomerRepository } from '../usage/customers.repository';
import { IngestService } from '../usage/ingest.service';
import { UsageRepository } from '../usage/usage.repository';
import { UsageTestSeeder } from './seder.tester';
import { SeedUsageTestCommand } from './seeder.command';

@Module({
  imports: [
    DrizzleModule,
    ConfigModule,
    // ingest checks caps and queues webhooks, so seeding needs the queue too
    BullModule.forRoot({
      redis: {
        host: requireEnv('REDIS_HOST'),
        port: requirePort('REDIS_PORT'),
      },
    }),
    BrakeModule,
    HooksModule,
  ],
  providers: [
    CustomerRepository,
    UsageRepository,
    IngestService,
    UsageTestSeeder,
    SeedUsageTestCommand,
  ],
  exports: [UsageTestSeeder],
})
export class SeederModule {}
