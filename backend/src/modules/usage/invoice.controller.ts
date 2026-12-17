import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  StreamableFile,
} from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CustomerId } from '../../auth/decorators';
import { InvoiceService } from './invoice.service';

@ApiTags('Invoices')
@ApiSecurity('api-key')
@Controller('v1/invoices')
export class InvoiceController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get()
  @ApiOperation({ summary: 'List invoices' })
  list(@CustomerId() customerId: string) {
    return this.invoices.list(customerId);
  }

  @Get(':invoiceId')
  @ApiOperation({ summary: 'Invoice with line items' })
  get(
    @CustomerId() customerId: string,
    @Param('invoiceId', ParseUUIDPipe) id: string,
  ) {
    return this.invoices.get(customerId, id);
  }

  @Get(':invoiceId/download')
  @ApiOperation({ summary: 'Download the invoice file' })
  async download(
    @CustomerId() customerId: string,
    @Param('invoiceId', ParseUUIDPipe) id: string,
  ) {
    const file = await this.invoices.download(customerId, id);
    return new StreamableFile(file.body, {
      type: file.contentType,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }
}
