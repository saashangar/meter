import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { AdminOnly, CustomerId } from '../../auth/decorators';
import { SettingsRepository, unsafeReason } from '../hooks/hooks.module';
import {
  CapListView,
  CapStatusView,
  CheckDto,
  CheckView,
  CustomerLeversView,
  DeclareLeversDto,
  LeverKeyValue,
  LeverKeyValues,
  LeverListView,
  LeverPullView,
  PullLeverDto,
  SetCapDto,
  SettingsDto,
  SettingsView,
  ToggleLeverDto,
} from './brake.dto';
import { BrakeService } from './brake.service';
import { LeversService } from './levers.service';

const leverKey = (key: string): LeverKeyValue => {
  if (!(LeverKeyValues as readonly string[]).includes(key))
    throw new UnprocessableEntityException(`No lever called ${key}`);
  return key as LeverKeyValue;
};

/** What the founder's app asks before starting new work. Customer API key. */
@ApiTags('Brake')
@ApiSecurity('api-key')
@Controller('v1/check')
export class CheckController {
  constructor(private readonly brake: BrakeService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Ask before starting new work: ok, go_cheap or hand_off',
    description:
      'Answers from the usage Meter has counted this month; nothing is reserved, so checks made at the same moment get the same answer. ' +
      'With session_id the first answer is kept for that session, and every later check for it returns the same one: a session that started is never told to stop. ' +
      'If Meter does not answer, your app should go on as ok.',
  })
  @ApiOkResponse({ type: CheckView })
  check(
    @CustomerId() customerId: string,
    @Body() dto: CheckDto,
  ): Promise<CheckView> {
    return this.brake.check(customerId, dto.session_id);
  }
}

/** Caps, levers and settings: what the founder's dashboard changes. Admin key only. */
@ApiTags('Brake')
@Controller('v1/admin')
@AdminOnly()
export class BrakeController {
  constructor(
    private readonly brake: BrakeService,
    private readonly levers: LeversService,
    private readonly settings: SettingsRepository,
  ) {}

  @Get('caps')
  @ApiOperation({ summary: 'Every customer with a cap, and where they stand' })
  @ApiOkResponse({ type: CapListView })
  caps(): Promise<CapListView> {
    return this.brake.list();
  }

  @Get('customers/:id/cap')
  @ApiOperation({ summary: "A customer's cap and where they stand" })
  @ApiOkResponse({ type: CapStatusView })
  cap(@Param('id', ParseUUIDPipe) id: string): Promise<CapStatusView> {
    return this.brake.status(id);
  }

  @Put('customers/:id/cap')
  @ApiOperation({ summary: "Set or change a customer's cap" })
  @ApiOkResponse({ type: CapStatusView })
  setCap(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetCapDto,
  ): Promise<CapStatusView> {
    return this.brake.setCap(id, dto);
  }

  @Delete('customers/:id/cap')
  @ApiOperation({ summary: "Remove a customer's cap" })
  @ApiOkResponse({ type: CapStatusView })
  removeCap(@Param('id', ParseUUIDPipe) id: string): Promise<CapStatusView> {
    return this.brake.removeCap(id);
  }

  @Get('levers')
  @ApiOperation({ summary: 'The levers your app declared' })
  @ApiOkResponse({ type: LeverListView })
  leverList(): Promise<LeverListView> {
    return this.levers.list();
  }

  @Put('levers')
  @ApiOperation({
    summary: 'Declare what Meter may change, and where to ask',
    description:
      'Replaces the declaration. A URL that resolves to a private, loopback or link-local address is refused with 422.',
  })
  @ApiOkResponse({ type: LeverListView })
  declare(@Body() dto: DeclareLeversDto): Promise<LeverListView> {
    return this.levers.declare(dto);
  }

  @Patch('levers/:key')
  @ApiParam({ name: 'key', enum: LeverKeyValues })
  @ApiOperation({
    summary: 'Switch a declared lever on or off in the dashboard',
  })
  @ApiOkResponse({ type: LeverListView })
  toggle(
    @Param('key') key: string,
    @Body() dto: ToggleLeverDto,
  ): Promise<LeverListView> {
    return this.levers.toggle(leverKey(key), dto.enabled);
  }

  @Get('customers/:id/levers')
  @ApiOperation({
    summary: 'Where each switched-on lever stands for a customer',
  })
  @ApiOkResponse({ type: CustomerLeversView })
  leverState(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerLeversView> {
    return this.levers.state(id);
  }

  @Post('customers/:id/levers/:key')
  @HttpCode(200)
  @ApiParam({ name: 'key', enum: LeverKeyValues })
  @ApiOperation({
    summary: 'Ask your app to move a lever for a customer',
    description:
      'Meter posts a signed request to the lever URL. 502 when your app does not take it.',
  })
  @ApiOkResponse({ type: LeverPullView })
  pull(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key') key: string,
    @Body() dto: PullLeverDto,
  ): Promise<LeverPullView> {
    return this.levers.pull(id, leverKey(key), dto.to);
  }

  @Delete('lever-pulls/:id')
  @ApiOperation({ summary: 'Undo: ask your app to put the lever back' })
  @ApiOkResponse({ type: LeverPullView })
  undoPull(@Param('id', ParseUUIDPipe) id: string): Promise<LeverPullView> {
    return this.levers.undo(id);
  }

  @Get('settings')
  @ApiOperation({ summary: 'The webhook URL and the brand on buyer pages' })
  @ApiOkResponse({ type: SettingsView })
  async settingsGet(): Promise<SettingsView> {
    const s = await this.settings.all();
    return {
      ...(s.hook_url ? { hookUrl: s.hook_url } : {}),
      ...(s.brand_name ? { brandName: s.brand_name } : {}),
    };
  }

  @Put('settings')
  @ApiOperation({
    summary:
      'Change the webhook URL or the brand. A private webhook URL is refused with 422.',
  })
  @ApiOkResponse({ type: SettingsView })
  async settingsPut(@Body() dto: SettingsDto): Promise<SettingsView> {
    if (dto.hook_url) {
      const why = await unsafeReason(dto.hook_url);
      if (why)
        throw new UnprocessableEntityException(
          `The webhook URL is refused: ${why}`,
        );
    }
    if (dto.hook_url !== undefined)
      await this.settings.set('hook_url', dto.hook_url || null);
    if (dto.brand_name !== undefined)
      await this.settings.set('brand_name', dto.brand_name.trim() || null);
    return this.settingsGet();
  }
}
