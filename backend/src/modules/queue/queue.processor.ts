import { Processor, Process } from '@nestjs/bull';
import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Job } from 'bull';
import { ReportFormat } from '../usage/dto/index.dto';
import { InvoiceRepository } from '../usage/invoice.repository';
import { InvoiceService } from '../usage/invoice.service';
import { QueueService } from './queue.service';
import { UsageService } from '../usage/usage.service';

@Processor('usage-reports')
export class ReportProcessor {
  private readonly logger = new Logger(ReportProcessor.name);

  constructor(private readonly usageService: UsageService) {}

  @Process('generate-report')
  async handleReportGeneration(
    job: Job<{
      reportId: string;
      customerId: string;
      format: ReportFormat;
      startDate?: Date;
      endDate?: Date;
    }>,
  ) {
    this.logger.log(`Starting report generation job ${job.id}`);

    try {
      // Generate the report here
      await this.usageService.processReportJob(job.data.reportId);

      return job.id;
    } catch (error) {
      this.logger.error(`Report generation failed for job ${job.id}:  `);
      throw error;
    }
  }
}

@Processor('billing-jobs')
export class BillingProcessor implements OnApplicationBootstrap {
  private readonly logger = new Logger(BillingProcessor.name);

  constructor(
    private readonly invoiceService: InvoiceService,
    private readonly invoices: InvoiceRepository,
    private readonly queueService: QueueService,
  ) {}

  // picks up invoices left behind by a crash or by exhausted retries
  async onApplicationBootstrap() {
    for (const { id } of await this.invoices.findUnissued()) {
      await this.queueService.addInvoiceJob(id);
    }
  }

  @Process('issue-invoice')
  async handleInvoice(job: Job<{ invoiceId: string }>) {
    try {
      await this.invoiceService.issue(job.data.invoiceId);
    } catch (error: any) {
      this.logger.error(
        `Invoice ${job.data.invoiceId} attempt ${job.attemptsMade + 1} failed: ${error.message}`,
      );
      if (job.attemptsMade + 1 >= job.opts.attempts) {
        await this.invoices.markFailed(job.data.invoiceId, error.message);
      }
      throw error;
    }
  }
}
