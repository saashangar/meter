import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module';
import { DrizzleModule } from '../drizzle/drizzle.module';
import { CustomerRepository } from '../usage/customers.repository';
import { IngestService } from '../usage/ingest.service';
import { UsageRepository } from '../usage/usage.repository';
import { UsageTestSeeder } from './seder.tester';
import { SeedUsageTestCommand } from './seeder.command';

@Module({
  imports: [DrizzleModule, ConfigModule],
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
