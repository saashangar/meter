import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, Matches, Max, Min } from 'class-validator';
import { CapView, DecisionValue, DecisionValues } from '../brake/brake.dto';
import { AgentKind, AgentKindValues } from '../usage/dto/index.dto';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class ForecastQuery {
  @ApiProperty({
    required: false,
    example: '2026-12-17',
    description:
      'Forecast as of the start of this day, UTC, from the days before it. Defaults to today.',
  })
  @IsOptional()
  @Matches(DAY)
  asOf?: string;
}

export class ForecastModelView {
  @ApiProperty({
    description:
      'Always true: the model was trained on synthetic customers only',
  })
  synthetic: boolean;
  @ApiProperty({
    example: 'trees',
    description:
      'What ships: a model (logistic, trees) or a baseline (pace, week)',
  })
  ships: string;
  @ApiProperty({ description: 'Why it ships, from its evaluation' })
  why: string;
  @ApiProperty({
    example: 1.5,
    description: 'A loss: the month costs at least this many times the price',
  })
  lossFactor: number;
}

export class ForecastView {
  @ApiProperty() customerId: string;
  @ApiProperty() customerName: string;
  @ApiProperty() agentName: string;
  @ApiProperty({ enum: AgentKindValues }) agentKind: AgentKind;
  @ApiProperty({ example: 'STARTER' }) plan: string;
  @ApiProperty({ example: 99, description: 'What they pay for the month' })
  price: number;
  @ApiProperty({ example: 42.1, description: 'What they cost you so far' })
  spent: number;
  @ApiProperty({
    example: 400,
    description: 'Where the month is heading at the recent pace, whole dollars',
  })
  projected: number;
  @ApiProperty({
    example: 301,
    description: 'projected − price: what they would lose you. A prediction.',
  })
  loss: number;
  @ApiProperty({
    example: 3.1,
    description: "The last 3 days' cost against the days before",
  })
  trend: number;
  @ApiProperty({ example: 0.82, description: "The model's score" })
  score: number;
  @ApiProperty({ example: 0.7, description: 'The score at which it warns' })
  threshold: number;
  @ApiProperty({
    example: 12,
    description: 'The day of the month the model first warned',
  })
  since: number;
  @ApiProperty({ example: 16, description: 'Whole days of the month so far' })
  day: number;
  @ApiProperty({ example: 31 }) days: number;
  @ApiProperty({
    type: [Number],
    description: 'Cost of each day so far, the 1st first',
  })
  daily: number[];
  @ApiProperty({ type: CapView, required: false }) cap?: CapView;
  @ApiProperty({ enum: DecisionValues, description: 'Where their cap stands' })
  decision: DecisionValue;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The amount you asked to hear about, if any',
  })
  watch: number | null;
}

export class ForecastsView {
  @ApiProperty({ example: '2026-12-17' }) asOf: string;
  @ApiProperty({ example: '2026-12' }) month: string;
  @ApiProperty({ type: ForecastModelView }) model: ForecastModelView;
  @ApiProperty({
    type: [ForecastView],
    description:
      'Customers the model expects to cost far more than they pay by month end, biggest first. Predictions: never counted in what you keep.',
  })
  forecasts: ForecastView[];
}

export class WatchDto {
  @ApiProperty({
    example: 99,
    description: "Tell me when this month's cost passes this",
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e9)
  amount: number;
}

export class WatchView {
  @ApiProperty() customerId: string;
  @ApiProperty({ type: Number, nullable: true, example: 99 })
  amount: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'When it passed this month, if it has',
  })
  passedAt: string | null;
}
