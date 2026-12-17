import { toCsv } from './csv';
import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { QueueService } from '../queue/queue.service';
import { S3Service } from '../s3/s3.service';
import {
  CreateUsageEventDto,
  ReportFormat,
  ReportRequestBodyDto,
  UsageQuery,
} from './dto/index.dto';
import { InvoiceRepository } from './invoice.repository';
import { UsageRepository } from './usage.repository';

@Injectable()
export class UsageService {
  private readonly logger = new Logger(UsageService.name);

  constructor(
    private readonly repository: UsageRepository,
    private readonly invoices: InvoiceRepository,
    private readonly queueService: QueueService,
    private readonly s3Service: S3Service,
  ) {}

  // ========== Usage Events ==========
  async createUsageEvent(customerId: string, dto: CreateUsageEventDto) {
    const event = await this.repository.createUsageEvent(customerId, dto);
    this.logger.log(
      `${event.duplicate ? 'Ignored duplicate' : 'Recorded'} event ${dto.event_id} for ${customerId}`,
    );
    return event;
  }

  getUsageEvents(customerId: string, query: UsageQuery) {
    return this.repository.findUsageEvents({ ...query, customerId });
  }

  // ========== Usage Summary & Billing ==========
  async getUsageSummary(customerId: string) {
    try {
      const summary = await this.repository.getCustomerUsageSummary(customerId);
      this.logger.log(`Fetched usage summary for customer ${customerId}`);
      return summary;
    } catch (error: any) {
      this.logger.error(`Failed to get usage summary: ${error.message}`);
      throw error;
    }
  }
  async resetUsageSummary(customerId: string) {
    try {
      const summary = await this.repository.resetUsageSummary(customerId);
      this.logger.log(`Reset open usage for customer ${customerId}`);
      return summary;
    } catch (error: any) {
      this.logger.error(`Failed to reset usage: ${error.message}`);
      throw error;
    }
  }

  async closeBillingPeriod(customerId: string) {
    const invoice = await this.invoices.closePeriod(customerId);
    // if this fails the invoice stays PENDING and is queued again on boot
    await this.queueService.addInvoiceJob(invoice.id);
    return {
      invoiceId: invoice.id,
      status: invoice.status,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      totalAmount: Number(invoice.totalAmount),
    };
  }

  // ========== Reports ==========
  async generateReport(customerId: string, dto: ReportRequestBodyDto) {
    const report = await this.repository.createReportJob({
      customerId,
      format: dto.format,
      startDate: dto.startDate ? new Date(dto.startDate) : new Date(0),
      endDate: dto.endDate ? new Date(dto.endDate) : new Date(),
    });
    const job = await this.queueService.addReportJob({
      reportId: report.id,
      customerId,
      format: dto.format,
    });
    return await this.repository.updateReportStatus({
      id: report.id,
      jobId: job.jobId.toString(),
      status: 'PENDING',
    });
  }

  async getReport(customerId: string, reportId: string) {
    const report = await this.repository.getReportStatus(reportId);
    // another customer's report looks the same as a missing one
    if (report.customerId !== customerId) {
      throw new NotFoundException('Report not found');
    }
    return report;
  }

  async downloadReport(customerId: string, reportId: string) {
    const report = await this.getReport(customerId, reportId);
    if (report.status !== 'COMPLETED') {
      throw new NotFoundException('Report file is not ready');
    }
    const file = await this.s3Service.getObject(report.filePath);
    return { ...file, filename: report.filePath.split('/').pop() };
  }

  async processReportJob(reportId: string) {
    try {
      // Get report details
      const report = await this.repository.getReportStatus(reportId);

      // Update status to processing
      await this.repository.updateReportStatus({
        id: reportId,
        status: 'PROCESSING',
      });

      // Generate the report data
      const usageData = await this.repository.findReportEvents(
        report.customerId,
        report.startDate,
        report.endDate,
      );

      // Generate the report file
      let fileContent: Buffer | string;
      let fileExtension: string;

      switch (report.format) {
        case 'CSV':
          fileContent = this.generateCsvReport(usageData);
          fileExtension = 'csv';
          break;
        case 'PDF':
          fileContent = await this.generatePdfReport(usageData);
          fileExtension = 'pdf';
          break;
        case 'JSON':
          fileContent = JSON.stringify(usageData, null, 2);
          fileExtension = 'json';
          break;
        default:
          throw new Error(`Unsupported report format: ${report.format}`);
      }

      // Prepare S3 key
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const s3Key = `${report.customerId}/${reportId}-${timestamp}.${fileExtension}`;

      await this.s3Service.putObject(
        s3Key,
        typeof fileContent === 'string'
          ? Buffer.from(fileContent)
          : fileContent,
        this.getMimeType(report.format),
      );

      // Update status to completed
      await this.repository.updateReportStatus({
        id: reportId,
        status: 'COMPLETED',
        filePath: s3Key,
      });

      this.logger.log(`Completed report generation for job ${reportId}`);
    } catch (error: any) {
      this.logger.error(
        `Report generation failed for job ${reportId}: ${error.message}`,
      );
      await this.repository.updateReportStatus({
        id: reportId,
        status: 'FAILED',
        error: error.message,
      });
      throw error;
    }
  }

  private getMimeType(format: ReportFormat): string {
    switch (format) {
      case 'PDF':
        return 'application/pdf';
      case 'CSV':
        return 'text/csv';
      case 'JSON':
        return 'application/json';
      default:
        return 'application/octet-stream';
    }
  }

  private generateCsvReport(data: any[]): string {
    return toCsv([
      ['Timestamp', 'Event ID', 'Event Type', 'Units', 'Service', 'Metadata'],
      ...data.map((event) => [
        event.timestamp.toISOString(),
        event.eventId,
        event.eventType,
        event.units,
        event.serviceId || 'N/A',
        JSON.stringify(event.metadata || {}),
      ]),
    ]);
  }

  private generatePdfReport(data: any[]): Promise<Buffer> {
    // Example using pdfkit - you'll need to install it first
    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];

    doc.fontSize(18).text('Usage Report', { align: 'center' });
    doc.moveDown();

    // Add report details
    doc.fontSize(12).text(
      `Generated on: ${new Date().toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })}`,
    );
    doc.moveDown();

    // Add usage data
    doc.fontSize(14).text('Usage Events:');
    data.forEach((event) => {
      const date = new Date(event.timestamp);

      const dateOnly = date.toLocaleDateString('en-US', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      doc
        .fontSize(10)
        .text(`${dateOnly} - ${event.eventType}`)
        .text(`Units: ${event.units} | Service: ${event.serviceId || 'N/A'}`);
      doc.moveDown(0.5);
    });

    // Collect PDF chunks
    doc.on('data', (chunk) => chunks.push(chunk));

    return new Promise((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.end();
    });
  }

  // ========== Health Check ==========
  async healthCheck() {
    try {
      // Check database connection
      await this.repository.ping();

      // Check Redis connection
      await this.queueService.ping();

      // Check storage connection
      if (!(await this.s3Service.ping())) {
        throw new ServiceUnavailableException('Storage unreachable');
      }

      return {
        status: 'OK',
        database: 'connected',
        queue: 'connected',
        storage: 'connected',
        timestamp: new Date(),
      };
    } catch (error: any) {
      this.logger.error(`Health check failed: ${error.message}`);
      throw error;
    }
  }
}
