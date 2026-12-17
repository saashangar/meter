import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminOnly } from '../../auth/decorators';
import {
  CreatePriceDto,
  EventDetailView,
  MarginQuery,
  MarginsView,
  PriceView,
} from '../usage/dto/views.dto';
import { CostRepository } from './cost.repository';

@ApiTags('Cost')
@AdminOnly()
@Controller('v1/admin')
export class CostController {
  constructor(private readonly cost: CostRepository) {}

  @Get('prices')
  @ApiOperation({ summary: 'Price rows, newest first per item' })
  @ApiOkResponse({ type: [PriceView] })
  prices(): Promise<PriceView[]> {
    return this.cost.listPrices();
  }

  @Post('prices')
  @ApiOperation({
    summary: 'Set a price from a date',
    description:
      'Adds a row; nothing is overwritten. Events are costed with the price in force at their time, ' +
      'and lines already costed keep the price they were costed at.',
  })
  @ApiCreatedResponse({ type: PriceView })
  addPrice(@Body() dto: CreatePriceDto): Promise<PriceView> {
    return this.cost.addPrice(dto);
  }

  @Get('events/:id')
  @ApiOperation({
    summary: 'One event: its cost total and the lines behind it',
  })
  @ApiOkResponse({ type: EventDetailView })
  event(@Param('id', ParseUUIDPipe) id: string): Promise<EventDetailView> {
    return this.cost.event(id);
  }

  @Get('margins')
  @ApiOperation({
    summary:
      'Charged, cost and what you keep, per customer and agent, for a month',
  })
  @ApiOkResponse({ type: MarginsView })
  margins(@Query() query: MarginQuery): Promise<MarginsView> {
    return this.cost.margins(query.month);
  }
}
