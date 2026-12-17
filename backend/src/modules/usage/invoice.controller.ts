import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { InvoiceView } from './dto/views.dto';
import { CustomerId } from '../../auth/decorators';
import { InvoiceService } from './invoice.service';

@ApiTags('Invoices')
@ApiSecurity('api-key')
@Controller('v1/invoices')
export class InvoiceController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get()
  @ApiOperation({ summary: 'List invoices' })
  @ApiOkResponse({ type: [InvoiceView] })
  list(@CustomerId() customerId: string): Promise<InvoiceView[]> {
    return this.invoices.list(customerId);
  }

  @Get(':invoiceId')
  @ApiOperation({ summary: 'Invoice with line items' })
  @ApiOkResponse({ type: InvoiceView })
  get(
    @CustomerId() customerId: string,
    @Param('invoiceId', ParseUUIDPipe) id: string,
  ): Promise<InvoiceView> {
    return this.invoices.get(customerId, id);
  }

  @Get(':invoiceId/download')
  @ApiOperation({ summary: 'Download the invoice file' })
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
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
