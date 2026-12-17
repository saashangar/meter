import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AdminOnly, CustomerId } from '../../auth/decorators';
import {
  CreateUsageEventDto,
  ReportRequestBodyDto,
  UsageQuery,
} from './dto/index.dto';
import {
  CloseBillingView,
  DeleteUsageView,
  ReportView,
  UsageEventRowView,
  UsageEventView,
  UsageSummaryView,
} from './dto/views.dto';
import { IngestService } from './ingest.service';
import { UsageService } from './usage.service';

@ApiTags('Usage')
@ApiSecurity('api-key')
@Controller('v1/usage')
export class UsageController {
  constructor(
    private readonly usageService: UsageService,
    private readonly ingest: IngestService,
  ) {}

  @Post()
  @ApiOperation({
    summary: 'Record a usage event with its cost lines (201 new, 200 replay)',
    description:
      'Idempotent on event_id per customer, cost lines included: a replay returns ' +
      'what was first recorded and changes nothing. 422 for a field the API does not know, ' +
      'or a line with units and no price in force at the event time.',
  })
  @ApiCreatedResponse({ type: UsageEventView, description: 'Recorded' })
  @ApiOkResponse({
    type: UsageEventView,
    description: 'Already recorded; duplicate is true',
  })
  async record(
    @CustomerId() customerId: string,
    @Body() dto: CreateUsageEventDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UsageEventView> {
    const event = await this.ingest.createUsageEvent(customerId, dto);
    res.status(event.duplicate ? HttpStatus.OK : HttpStatus.CREATED);
    return event;
  }

  @Get()
  @ApiOperation({ summary: 'Query usage events' })
  @ApiOkResponse({ type: [UsageEventRowView] })
  list(
    @CustomerId() customerId: string,
    @Query() query: UsageQuery,
  ): Promise<UsageEventRowView[]> {
    return this.usageService.getUsageEvents(customerId, query);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Current period usage and amount due' })
  @ApiOkResponse({ type: UsageSummaryView })
  summary(@CustomerId() customerId: string): Promise<UsageSummaryView> {
    return this.usageService.getUsageSummary(customerId);
  }

  @Post('reports')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Generate a usage report (async)' })
  @ApiAcceptedResponse({ type: ReportView })
  generateReport(
    @CustomerId() customerId: string,
    @Body() dto: ReportRequestBodyDto,
  ): Promise<ReportView> {
    return this.usageService.generateReport(
      customerId,
      dto,
    ) as Promise<ReportView>;
  }

  @Get('reports/:reportId')
  @ApiOperation({ summary: 'Check report status' })
  @ApiOkResponse({ type: ReportView })
  getReport(
    @CustomerId() customerId: string,
    @Param('reportId', ParseUUIDPipe) id: string,
  ): Promise<ReportView> {
    return this.usageService.getReport(customerId, id) as Promise<ReportView>;
  }

  @Get('reports/:reportId/download')
  @ApiOperation({ summary: 'Download a finished report' })
  @ApiProduces('text/csv', 'application/json', 'application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async downloadReport(
    @CustomerId() customerId: string,
    @Param('reportId', ParseUUIDPipe) id: string,
  ) {
    const file = await this.usageService.downloadReport(customerId, id);
    return new StreamableFile(file.body, {
      type: file.contentType,
      disposition: `attachment; filename="${file.filename}"`,
    });
  }

  @Delete(':customerId')
  @AdminOnly()
  @ApiOperation({
    summary: 'Delete open-period usage; invoices are kept (admin)',
    description:
      'Deletes events not yet on an invoice, with their cost lines. ' +
      'Billed events, invoices, reports and their files stay.',
  })
  @ApiOkResponse({ type: DeleteUsageView })
  reset(
    @Param('customerId', ParseUUIDPipe) customerId: string,
  ): Promise<DeleteUsageView> {
    return this.usageService.resetUsageSummary(customerId);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('billing/:customerId')
  @AdminOnly()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Close the billing period (admin)' })
  @ApiAcceptedResponse({ type: CloseBillingView })
  closePeriod(
    @Param('customerId', ParseUUIDPipe) customerId: string,
  ): Promise<CloseBillingView> {
    return this.usageService.closeBillingPeriod(customerId);
  }
}
