import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const DecisionValues = ['ok', 'go_cheap', 'hand_off'] as const;
export type DecisionValue = (typeof DecisionValues)[number];
export const MeasureValues = ['money', 'events'] as const;
export const LeverKeyValues = ['model', 'reread', 'pause'] as const;
export type LeverKeyValue = (typeof LeverKeyValues)[number];

// Same shape rule as trace ids: an id from the sender's own system, never text.
const SESSION_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

// ---------- the check ----------

export class CheckDto {
  @ApiProperty({
    required: false,
    example: 'call-7f3a',
    description:
      'Your id for the call, chat or run about to start. The first check for a session fixes its answer: later checks for it get the same one, however much it costs, so a session is never told to stop. Leave it out to ask about new work in general.',
  })
  @IsOptional()
  @Matches(SESSION_ID)
  session_id?: string;
}

export class CapView {
  @ApiProperty({ enum: MeasureValues }) measure: 'money' | 'events';
  @ApiProperty({
    example: 200,
    description: 'Dollars of cost, or events, a month',
  })
  limit: number;
  @ApiProperty({ example: 0.8 }) goCheapAt: number;
  @ApiProperty({ example: 1 }) handOffAt: number;
  @ApiProperty({
    example: 160,
    description: 'Spend at which new work goes cheap',
  })
  goCheapFrom: number;
  @ApiProperty({
    example: 200,
    description: 'Spend at which new work is handed off',
  })
  handOffFrom: number;
}

export class CheckView {
  @ApiProperty({ enum: DecisionValues, example: 'go_cheap' })
  decision: DecisionValue;
  @ApiProperty({
    example:
      'This month has reached $190.00, past the cheaper-model point of $160.00.',
  })
  reason: string;
  @ApiProperty({
    example: 190.000085,
    description: "This month's spend, as the cap measures it",
  })
  spent: number;
  @ApiProperty({ type: CapView, required: false }) cap?: CapView;
  @ApiProperty({ required: false, example: 'call-7f3a' }) sessionId?: string;
  @ApiProperty({
    required: false,
    description:
      'When the session first checked in; the decision is the one it got then',
  })
  sessionStartedAt?: Date;
}

// ---------- caps ----------

export class SetCapDto {
  @ApiProperty({ enum: MeasureValues }) @IsIn(MeasureValues) measure:
    'money' | 'events';
  @ApiProperty({ example: 200 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1e9)
  limit: number;
  @ApiProperty({
    example: 0.8,
    description: 'Share of the limit at which new work goes cheap',
  })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.01)
  @Max(5)
  go_cheap_at: number;
  @ApiProperty({
    example: 1,
    description:
      'Share of the limit at which new work is handed off; at least go_cheap_at',
  })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.01)
  @Max(5)
  hand_off_at: number;
}

export class CapStatusView {
  @ApiProperty() customerId: string;
  @ApiProperty() customerName: string;
  @ApiProperty({ type: CapView, required: false }) cap?: CapView;
  @ApiProperty({ example: 190.000085 }) spent: number;
  @ApiProperty({ enum: DecisionValues }) decision: DecisionValue;
  @ApiProperty() reason: string;
}

export class CapListView {
  @ApiProperty({ type: [CapStatusView] }) caps: CapStatusView[];
}

// ---------- levers ----------

export class LeverDeclarationDto {
  @ApiProperty({ enum: LeverKeyValues })
  @IsIn(LeverKeyValues)
  key: LeverKeyValue;
  @ApiProperty({ example: 'https://app.example.com/meter/levers' })
  @IsString()
  @MaxLength(2000)
  url: string;
}

export class DeclareLeversDto {
  @ApiProperty({
    type: [LeverDeclarationDto],
    description: 'Replaces what was declared before',
  })
  @ValidateNested({ each: true })
  @Type(() => LeverDeclarationDto)
  @ArrayMaxSize(LeverKeyValues.length)
  levers: LeverDeclarationDto[];
}

export class ToggleLeverDto {
  @ApiProperty() @IsBoolean() enabled: boolean;
}

export class LeverView {
  @ApiProperty({ enum: LeverKeyValues }) key: LeverKeyValue;
  @ApiProperty() url: string;
  @ApiProperty() enabled: boolean;
  @ApiProperty({
    description: 'The buyer would feel it, so the dashboard asks first',
  })
  askFirst: boolean;
  @ApiProperty({ type: [String], example: ['standard', 'cheap'] })
  values: string[];
}

export class LeverListView {
  @ApiProperty({ type: [LeverView] }) levers: LeverView[];
}

export class PullLeverDto {
  @ApiProperty({ example: 'cheap', description: "One of the lever's values" })
  @IsString()
  @MaxLength(32)
  to: string;
}

export class LeverPullView {
  @ApiProperty() id: string;
  @ApiProperty() customerId: string;
  @ApiProperty({ enum: LeverKeyValues }) lever: LeverKeyValue;
  @ApiProperty({ example: 'standard' }) from: string;
  @ApiProperty({ example: 'cheap' }) to: string;
  @ApiProperty({ enum: ['done', 'failed', 'undone'] }) status:
    'done' | 'failed' | 'undone';
  @ApiProperty({ required: false }) error?: string;
  @ApiProperty() createdAt: Date;
}

export class LeverStateView {
  @ApiProperty({ enum: LeverKeyValues }) key: LeverKeyValue;
  @ApiProperty({ example: 'cheap' }) value: string;
  @ApiProperty({
    required: false,
    description: 'The pull that set it, to undo',
  })
  pullId?: string;
}

export class CustomerLeversView {
  @ApiProperty() customerId: string;
  @ApiProperty({
    type: [LeverStateView],
    description: 'Declared, switched-on levers only',
  })
  levers: LeverStateView[];
}

// ---------- settings ----------

export class SettingsDto {
  @ApiProperty({
    required: false,
    example: 'https://app.example.com/meter/hooks',
    description: 'Empty string removes it',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  hook_url?: string;
  @ApiProperty({
    required: false,
    example: 'Brightline Voice',
    description: 'Shown on buyer pages',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  brand_name?: string;
}

export class SettingsView {
  @ApiProperty({ required: false }) hookUrl?: string;
  @ApiProperty({ required: false }) brandName?: string;
}
