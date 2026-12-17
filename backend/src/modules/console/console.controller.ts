import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminOnly } from '../../auth/decorators';
import {
  BillCheckView,
  CreateDismissalDto,
  DeletedView,
  DismissalView,
  FeedItemView,
  FeedQuery,
  MonthQuery,
  NeedsView,
  PlanChangeDto,
  PlanChangeView,
  ProviderBillDto,
  TimelineView,
  WhoAmIView,
} from './console.dto';
import { SettingsRepository } from '../hooks/hooks.module';
import { ConsoleRepository } from './console.repository';

const MONTH_PARAM = /^\d{4}-(0[1-9]|1[0-2])$/;

/** What the founder's dashboard reads and does. Admin key only. */
@ApiTags('Console')
@AdminOnly()
@Controller('v1/admin')
export class ConsoleController {
  constructor(
    private readonly console: ConsoleRepository,
    private readonly settings: SettingsRepository,
  ) {}

  @Get('whoami')
  @ApiOperation({
    summary: 'Check an admin key: 200 when it is right, 401 when not',
  })
  @ApiOkResponse({ type: WhoAmIView })
  async whoami(): Promise<WhoAmIView> {
    const demoFixture = await this.settings.get('demo_fixture');
    return { admin: true, ...(demoFixture ? { demoFixture } : {}) };
  }

  @Get('feed')
  @ApiOperation({
    summary: 'The latest events across every agent, each with its cost',
  })
  @ApiOkResponse({ type: [FeedItemView] })
  feed(@Query() query: FeedQuery): Promise<FeedItemView[]> {
    return this.console.feed(query.limit);
  }

  @Get('needs')
  @ApiOperation({
    summary:
      'Customers losing you money this month, with what you can do about each',
  })
  @ApiOkResponse({ type: NeedsView })
  needs(@Query() query: MonthQuery): Promise<NeedsView> {
    return this.console.needs(query.month);
  }

  @Post('needs/dismissals')
  @ApiOperation({
    summary:
      'Leave a customer for now, for one month. One click; undo by deleting it',
  })
  @ApiCreatedResponse({ type: DismissalView })
  dismiss(@Body() dto: CreateDismissalDto): Promise<DismissalView> {
    return this.console.dismiss(dto.customerId, dto.month);
  }

  @Delete('needs/dismissals/:id')
  @ApiOperation({ summary: 'Undo leaving a customer for now' })
  @ApiOkResponse({ type: DeletedView })
  undismiss(@Param('id', ParseUUIDPipe) id: string): Promise<DeletedView> {
    return this.console.undismiss(id);
  }

  @Get('customers/:id/plan-change')
  @ApiOperation({
    summary: "A customer's plan, and the one waiting for the next period",
  })
  @ApiOkResponse({ type: PlanChangeView })
  planChange(@Param('id', ParseUUIDPipe) id: string): Promise<PlanChangeView> {
    return this.console.planChange(id);
  }

  @Post('customers/:id/plan-change')
  @ApiOperation({
    summary:
      "Move a customer to another of their agent's plans, from the next period",
    description:
      'The customer will feel this: the dashboard asks first. The open period keeps its price.',
  })
  @ApiCreatedResponse({ type: PlanChangeView })
  changePlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PlanChangeDto,
  ): Promise<PlanChangeView> {
    return this.console.changePlan(id, dto.planId);
  }

  @Delete('customers/:id/plan-change')
  @ApiOperation({ summary: 'Cancel a waiting plan change' })
  @ApiOkResponse({ type: PlanChangeView })
  cancelPlanChange(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PlanChangeView> {
    return this.console.changePlan(id, null);
  }

  @Get('customers/:id/timeline')
  @ApiOperation({
    summary:
      "A customer's month: what they pay, cost and leave you, and every event with its cost lines",
  })
  @ApiOkResponse({ type: TimelineView })
  timeline(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MonthQuery,
  ): Promise<TimelineView> {
    return this.console.timeline(id, query.month);
  }

  @Get('provider-bills/:month')
  @ApiOperation({
    summary:
      "Meter's cost total for a month next to your provider bill, if entered",
  })
  @ApiOkResponse({ type: BillCheckView })
  billCheck(@Param('month') month: string): Promise<BillCheckView> {
    return this.console.billCheck(monthParam(month));
  }

  @Put('provider-bills/:month')
  @ApiOperation({
    summary: 'Enter what your providers billed for a month and see the gap',
  })
  @ApiOkResponse({ type: BillCheckView })
  enterBill(
    @Param('month') month: string,
    @Body() dto: ProviderBillDto,
  ): Promise<BillCheckView> {
    return this.console.enterBill(monthParam(month), dto.amount);
  }
}

function monthParam(month: string) {
  if (!MONTH_PARAM.test(month)) {
    throw new UnprocessableEntityException('month must be YYYY-MM');
  }
  return month;
}
