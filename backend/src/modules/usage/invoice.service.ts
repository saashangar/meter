import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { S3Service } from '../s3/s3.service';
import { toCsv } from './csv';
import { InvoiceRepository } from './invoice.repository';
import { invoiceLinesFor, Plan } from './pricing';

/** Numeric columns leave the API as numbers, whatever the driver returns. */
function toView(invoice: any) {
  return {
    ...invoice,
    totalUnits: Number(invoice.totalUnits),
    totalTokens: Number(invoice.totalTokens),
    totalAmount: Number(invoice.totalAmount),
    lines: invoice.lines?.map((line: any) => ({
      ...line,
      quantity: line.quantity === null ? null : Number(line.quantity),
      amount: Number(line.amount),
    })),
  };
}

@Injectable()
export class InvoiceService {
  private readonly logger = new Logger(InvoiceService.name);

  constructor(
    private readonly repository: InvoiceRepository,
    private readonly storage: S3Service,
  ) {}

  /** Run by the billing queue worker. Safe to retry. */
  async issue(invoiceId: string) {
    const invoice = await this.repository.findById(invoiceId);
    if (invoice.status === 'ISSUED') return;

    const lines = invoiceLinesFor(invoice.plan as Plan, {
      units: invoice.totalUnits,
      tokens: invoice.totalTokens,
    });
    const csv = toCsv([
      ['invoice_id', invoice.id],
      ['period_start', invoice.periodStart.toISOString()],
      ['period_end', invoice.periodEnd.toISOString()],
      [],
      ['kind', 'description', 'quantity', 'amount_usd'],
      ...lines.map((line) => [
        line.kind,
        line.description,
        line.quantity,
        line.amount.toFixed(2),
      ]),
    ]);
    const key = `invoices/${invoice.customerId}/${invoice.id}.csv`;
    await this.storage.putObject(key, Buffer.from(csv), 'text/csv');
    await this.repository.markIssued(invoice.id, lines, key);
    this.logger.log(`Issued invoice ${invoice.id}`);
  }

  async list(customerId: string) {
    const rows = await this.repository.findByCustomer(customerId);
    return rows.map(toView);
  }

  async get(customerId: string, invoiceId: string) {
    return toView(await this.owned(customerId, invoiceId));
  }

  private async owned(customerId: string, invoiceId: string) {
    const invoice = await this.repository.findById(invoiceId);
    if (invoice.customerId !== customerId) {
      throw new NotFoundException('Invoice not found');
    }
    return invoice;
  }

  async download(customerId: string, invoiceId: string) {
    const invoice = await this.owned(customerId, invoiceId);
    if (invoice.status !== 'ISSUED') {
      throw new NotFoundException('Invoice file is not ready');
    }
    const file = await this.storage.getObject(invoice.fileKey);
    return { ...file, filename: `invoice-${invoice.id}.csv` };
  }
}
