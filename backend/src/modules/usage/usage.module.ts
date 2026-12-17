import { Module } from '@nestjs/common';
import { BrakeModule } from '../brake/brake.module';
import { S3Service } from '../s3/s3.service';
import { AdminController } from './admin.controller';
import { CustomerRepository } from './customers.repository';
import { InvoiceController } from './invoice.controller';
import { InvoiceRepository } from './invoice.repository';
import { IngestService } from './ingest.service';
import { InvoiceService } from './invoice.service';
import { UsageController } from './usage.controller';
import { UsageRepository } from './usage.repository';
import { UsageService } from './usage.service';

@Module({
  imports: [BrakeModule],
  controllers: [UsageController, InvoiceController, AdminController],
  providers: [
    CustomerRepository,
    InvoiceRepository,
    IngestService,
    InvoiceService,
    S3Service,
    UsageService,
    UsageRepository,
  ],
  exports: [
    CustomerRepository,
    IngestService,
    InvoiceRepository,
    InvoiceService,
    UsageService,
    UsageRepository,
  ],
})
export class UsageModule {}
