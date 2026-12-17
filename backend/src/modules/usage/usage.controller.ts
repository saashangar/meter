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
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { AdminOnly, CustomerId } from '../../auth/decorators';
import {
  CreateUsageEventDto,
  ReportRequestBodyDto,
  UsageQuery,
} from './dto/index.dto';
import { UsageService } from './usage.service';

@ApiTags('Usage')
@ApiSecurity('api-key')
@Controller('v1/usage')
export class UsageController {
  constructor(private readonly usageService: UsageService) {}

  @Post()
  @ApiOperation({
    summary: 'Submit a usage event (201 new, 200 duplicate event_id)',
  })
  async createUsageEvent(
    @CustomerId() customerId: string,
    @Body() dto: CreateUsageEventDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const event = await this.usageService.createUsageEvent(customerId, dto);
    res.status(event.duplicate ? HttpStatus.OK : HttpStatus.CREATED);
    return event;
  }

  @Get()
  @ApiOperation({ summary: 'Query usage events' })
  queryUsageEvents(
    @CustomerId() customerId: string,
    @Query() query: UsageQuery,
  ) {
    return this.usageService.getUsageEvents(customerId, query);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Current period usage and amount due' })
  getSummary(@CustomerId() customerId: string) {
    return this.usageService.getUsageSummary(customerId);
  }

  @Post('reports')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Generate a usage report (async)' })
  generateReport(
    @CustomerId() customerId: string,
    @Body() dto: ReportRequestBodyDto,
  ) {
    return this.usageService.generateReport(customerId, dto);
  }

  @Get('reports/:reportId')
  @ApiOperation({ summary: 'Check report status' })
  getReport(
    @CustomerId() customerId: string,
    @Param('reportId', ParseUUIDPipe) id: string,
  ) {
    return this.usageService.getReport(customerId, id);
  }

  @Get('reports/:reportId/download')
  @ApiOperation({ summary: 'Download a finished report' })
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
      'Deletes events not yet on an invoice and zeroes the open totals. ' +
      'Billed events, invoices, reports and their files stay.',
  })
  resetUsage(@Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.usageService.resetUsageSummary(customerId);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('billing/:customerId')
  @AdminOnly()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Close the billing period (admin)' })
  processBilling(@Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.usageService.closeBillingPeriod(customerId);
  }
}
