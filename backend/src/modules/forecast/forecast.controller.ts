import {
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminOnly } from '../../auth/decorators';
import { BrakeModule } from '../brake/brake.module';
import { WatchService } from '../brake/watch.service';
import {
  ForecastQuery,
  ForecastsView,
  WatchDto,
  WatchView,
} from './forecast.dto';
import { dayStart, ForecastRepository } from './forecast.repository';

/** The forecast, and the watch that goes with it. Admin key only. */
@ApiTags('Forecast')
@AdminOnly()
@Controller('v1/admin')
export class ForecastController {
  constructor(
    private readonly repo: ForecastRepository,
    private readonly watches: WatchService,
  ) {}

  @Get('forecasts')
  @ApiOperation({
    summary:
      'Customers the model expects to cost far more than they pay by month end. Predictions, from a model trained on synthetic data.',
  })
  @ApiOkResponse({ type: ForecastsView })
  forecasts(@Query() query: ForecastQuery): Promise<ForecastsView> {
    const cutoff = dayStart(query.asOf);
    if (!cutoff) throw new UnprocessableEntityException('asOf is not a day');
    return this.repo.forecasts(cutoff);
  }

  @Get('customers/:id/watch')
  @ApiOperation({ summary: 'The amount you asked to hear about, if any' })
  @ApiOkResponse({ type: WatchView })
  watch(@Param('id', ParseUUIDPipe) id: string): Promise<WatchView> {
    return this.watches.get(id);
  }

  @Put('customers/:id/watch')
  @ApiOperation({
    summary:
      "Tell me when this customer's cost this month passes an amount: a webhook, once a month",
  })
  @ApiOkResponse({ type: WatchView })
  setWatch(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WatchDto,
  ): Promise<WatchView> {
    return this.watches.set(id, dto.amount);
  }

  @Delete('customers/:id/watch')
  @ApiOperation({ summary: 'Stop watching' })
  @ApiOkResponse({ type: WatchView })
  removeWatch(@Param('id', ParseUUIDPipe) id: string): Promise<WatchView> {
    return this.watches.remove(id);
  }
}

@Module({
  imports: [BrakeModule],
  controllers: [ForecastController],
  providers: [ForecastRepository],
})
export class ForecastModule {}
