import { ApiProperty, IntersectionType, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

// ========== Enums ==========
export const PricingTierValues = [
  'FREE',
  'BASIC',
  'PRO',
  'ENTERPRISE',
] as const;
export type PricingTier = (typeof PricingTierValues)[number];

export const ReportStatusValues = [
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;
export type ReportStatus = (typeof ReportStatusValues)[number];

export const ReportFormatValues = ['PDF', 'CSV', 'JSON'] as const;
export type ReportFormat = (typeof ReportFormatValues)[number];

export const UsageEventTypeValues = [
  'API_CALL',
  'STORAGE',
  'DATA_TRANSFER',
  'COMPUTE',
  'TOKENS',
] as const;
export type UsageEventType = (typeof UsageEventTypeValues)[number];

export const CostKindValues = ['setup', 'running'] as const;
export type CostKind = (typeof CostKindValues)[number];

export const OutcomeValues = ['booked', 'resolved', 'failed', 'none'] as const;
export type Outcome = (typeof OutcomeValues)[number];

export const AgentKindValues = [
  'voice',
  'chatbot',
  'image',
  'coding',
  'support',
  'other',
] as const;
export type AgentKind = (typeof AgentKindValues)[number];

/** Keys for agents, plan tiers and cost items: no spaces, no prose. */
export const ITEM_KEY = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;
export const TRACE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

const IsWholeWhenTokens = () =>
  ValidateBy({
    name: 'wholeTokens',
    validator: {
      validate: (value, args) =>
        (args.object as { eventType?: string }).eventType !== 'TOKENS' ||
        Number.isInteger(Number(value)),
      defaultMessage: () => 'units must be a whole number for TOKENS',
    },
  });

// ========== Core Entities ==========
export class UsageEventEntity {
  @ApiProperty({
    example: 'evt_1042',
    description: 'Idempotency key, unique per customer',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  event_id: string;

  @ApiProperty({ enum: UsageEventTypeValues, example: 'API_CALL' })
  @IsIn(UsageEventTypeValues)
  @IsNotEmpty()
  eventType: UsageEventType;

  @ApiProperty({
    example: 5,
    required: false,
    description:
      "Billable quantity, priced by the customer's plan. For TOKENS, a whole number. " +
      'Leave out for an event that only carries cost (a nightly re-read).',
  })
  @IsWholeWhenTokens()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Max(1_000_000_000)
  @IsPositive()
  @IsOptional()
  units?: number;
}

export class CostLineDto {
  @ApiProperty({
    example: 'telephony',
    description:
      'Key of the cost item: lowercase letters, digits and . _ : -, up to 64. ' +
      'With units, it names the price row to use.',
  })
  @Matches(ITEM_KEY, { message: 'item must be a key like speech_to_text' })
  item: string;

  @ApiProperty({ enum: CostKindValues, required: false, default: 'running' })
  @IsIn(CostKindValues)
  @IsOptional()
  kind?: CostKind;

  @ApiProperty({
    example: 4.5,
    required: false,
    description: "Units used. Costed with the item's price at the event time.",
  })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0)
  @Max(1_000_000_000)
  @IsOptional()
  units?: number;

  @ApiProperty({
    example: 0.2025,
    required: false,
    description:
      'What it cost in dollars, when you know it. Wins over units × price.',
  })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0)
  @Max(1_000_000)
  @IsOptional()
  amount?: number;
}

export class CustomerUsageSummaryEntity {
  @ApiProperty({ example: '95b347fc-e6e9-4753-b4a5-b617f4cc5211' })
  @IsUUID()
  @IsNotEmpty()
  customerId: string;

  @ApiProperty({ example: '2023-08-01T00:00:00Z' })
  @IsDateString()
  @IsNotEmpty()
  currentPeriodStart: string;

  @ApiProperty({ example: '2023-08-31T23:59:59Z' })
  @IsDateString()
  @IsNotEmpty()
  currentPeriodEnd: string;

  @ApiProperty({ example: 1250.5 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  totalUnits: number;

  @ApiProperty({ enum: PricingTierValues, example: 'BASIC' })
  @IsIn(PricingTierValues)
  @IsNotEmpty()
  currentBillingPlan: PricingTier;
}

export class BillingDetailsEntity {
  @ApiProperty({ example: 29.99 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  baseFee: number;

  @ApiProperty({ example: 1000 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  includedUnits: number;

  @ApiProperty({ example: 0.01 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  overageRate: number;

  @ApiProperty({ example: 250 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  overageUnits: number;

  @ApiProperty({ example: 2.5 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  overageFee: number;

  @ApiProperty({ example: 32.49 })
  @IsNumber()
  @IsPositive()
  @IsNotEmpty()
  totalAmount: number;
}

export class ReportRequestEntity {
  @ApiProperty({ enum: ReportFormatValues })
  @IsIn(ReportFormatValues)
  @IsNotEmpty()
  format: ReportFormat;

  @ApiProperty({ example: new Date(Date.now()).toISOString(), required: false })
  @IsOptional()
  startDate?: Date;

  @ApiProperty({
    example: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    required: false,
  })
  @IsOptional()
  endDate?: Date;
}

export class ReportStatusEntity {
  @ApiProperty({
    example: '95b347fc-e6e9-4753-b4a5-b617f4cc5211',
    required: false,
  })
  @IsUUID()
  @IsOptional()
  customerId?: string;

  @ApiProperty({
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
    required: false,
  })
  @IsUUID()
  @IsOptional()
  jobId?: string;

  @ApiProperty({
    example: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
    required: false,
  })
  @IsUUID()
  @IsOptional()
  id?: string;

  @ApiProperty({ enum: ReportStatusValues, example: 'PROCESSING' })
  @IsIn(ReportStatusValues)
  @IsNotEmpty()
  status: ReportStatus;

  @ApiProperty({ example: '2023-08-15T12:00:00Z', required: false })
  @IsDateString()
  @IsOptional()
  createdAt?: Date;

  @ApiProperty({ example: '2023-08-15T12:05:00Z', required: false })
  @IsDateString()
  @IsOptional()
  completedAt?: Date;

  @ApiProperty({
    example: '/reports/user-123-august-2023.pdf',
    required: false,
  })
  @IsString()
  @IsOptional()
  filePath?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  error?: string;
}

// ========== Derived DTOs ==========
/**
 * Ingest contract v1. Numbers and known labels only: a field the API does
 * not know is rejected, so no free text can be stored.
 */
export class CreateUsageEventDto extends UsageEventEntity {
  @ApiProperty({ enum: OutcomeValues, required: false, default: 'none' })
  @IsIn(OutcomeValues)
  @IsOptional()
  outcome?: Outcome;

  @ApiProperty({
    example: '2026-12-17T14:03:00.000Z',
    required: false,
    description:
      'When it happened. Defaults to when it arrives. Prices are taken at this time.',
  })
  @IsDateString({ strict: true })
  @IsOptional()
  timestamp?: string;

  @ApiProperty({
    example: 251_000,
    required: false,
    description: 'How long the call, chat or run took, in milliseconds',
  })
  @IsInt()
  @Min(0)
  @Max(7 * 24 * 3600 * 1000)
  @IsOptional()
  duration_ms?: number;

  @ApiProperty({
    example: 'tr_8f3c41e9b7d24a06',
    required: false,
    description:
      'Your id for this run, to find it in your own logs. An id, not text.',
  })
  @Matches(TRACE_ID, {
    message: 'trace_id must be an id: letters, digits and _ . : -, up to 128',
  })
  @IsOptional()
  trace_id?: string;

  @ApiProperty({ type: [CostLineDto], required: false })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CostLineDto)
  @IsOptional()
  cost_lines?: CostLineDto[];
}

export class CustomerPayDto {
  @ApiProperty({ enum: ['month', 'go', 'both'] })
  @IsIn(['month', 'go', 'both'])
  how: 'month' | 'go' | 'both';

  @ApiProperty({ required: false, example: 149, description: 'Dollars a month, for month and both' })
  @ValidateIf((o) => o.how !== 'go')
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  monthly?: number;

  @ApiProperty({ required: false, example: 0.4, description: 'Dollars a unit, for go; for each unit past what is included, for both' })
  @ValidateIf((o) => o.how !== 'month')
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  @Max(100_000)
  rate?: number;

  @ApiProperty({ required: false, example: 500, description: 'Units in the monthly price, for both' })
  @ValidateIf((o) => o.how === 'both')
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  included?: number;
}

export class CreateCustomerDto {
  @ApiProperty({ example: 'Acme AI' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiProperty({
    example: 'BASIC',
    required: false,
    description: "Tier of one of the agent's plans. Send this or `pay`",
  })
  @ValidateIf((o) => o.plan !== undefined || !o.pay)
  @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  plan?: string;

  @ApiProperty({
    type: CustomerPayDto,
    required: false,
    description:
      'What this customer pays, instead of `plan`. An offered plan of the agent with the same figures is used; otherwise one is made for them alone',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CustomerPayDto)
  pay?: CustomerPayDto;

  @ApiProperty({
    required: false,
    description:
      'The agent this customer uses. Leave out for the default agent.',
  })
  @IsUUID()
  @IsOptional()
  agentId?: string;
}

export class ReportRequestBodyDto extends PickType(ReportRequestEntity, [
  'format',
  'startDate',
  'endDate',
] as const) {}

export class GetCustomerUsageResponse extends IntersectionType(
  CustomerUsageSummaryEntity,
  BillingDetailsEntity,
) {}

// ========== Filter/Query DTOs ==========
export class UsageFilterEntity {
  @ApiProperty({ enum: UsageEventTypeValues, required: false })
  @IsIn(UsageEventTypeValues)
  @IsOptional()
  eventType?: UsageEventType;

  @ApiProperty({ example: new Date(Date.now()).toISOString(), required: false })
  @IsDateString()
  @IsOptional()
  startDate?: string;

  @ApiProperty({
    example: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    required: false,
  })
  @IsDateString()
  @IsOptional()
  endDate?: string;
}

export class PaginationEntity {
  @ApiProperty({ required: false, default: 0 })
  @IsNumber()
  @IsOptional()
  offset?: number = 0;

  @ApiProperty({ required: false, default: 10 })
  @IsNumber()
  @IsOptional()
  limit?: number = 10;
}

export class UsageQuery extends IntersectionType(
  UsageFilterEntity,
  PaginationEntity,
) {}

// ========== Response DTOs ==========
export class GenerateReportResponse {
  @ApiProperty({ example: '3fa85f64-5717-4562-b3fc-2c963f66afa6' })
  jobId: string;
}

export class HealthCheckResponse {
  @ApiProperty({ example: 'OK' })
  status: string;

  @ApiProperty({ example: 'connected' })
  database: string;

  @ApiProperty({ example: 'connected' })
  queue: string;

  @ApiProperty({ example: 'connected' })
  storage: string;

  @ApiProperty({ example: '2026-12-17T14:00:00.000Z' })
  timestamp: Date;
}
