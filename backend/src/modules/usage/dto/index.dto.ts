import {
  ApiProperty,
  IntersectionType,
  PickType,
} from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsIn,
  Max,
  ValidateBy,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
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
  @IsEnum(UsageEventTypeValues)
  @IsNotEmpty()
  eventType: UsageEventType;

  @ApiProperty({
    example: 5,
    minimum: 0,
    description: 'Quantity. For TOKENS, a whole number of tokens',
  })
  @IsWholeWhenTokens()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Max(1_000_000_000)
  @IsPositive()
  @IsNotEmpty()
  units: number;

  @ApiProperty({
    example: { endpoint: '/api/users', method: 'GET' },
    required: false,
  })
  @IsOptional()
  metadata?: Record<string, any>;

  @ApiProperty({ example: 'user-api', required: false })
  @IsString()
  @IsOptional()
  serviceId?: string;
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
  @IsEnum(PricingTierValues)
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
  @IsEnum(ReportFormatValues)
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
  @IsEnum(ReportStatusValues)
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
export class CreateUsageEventDto extends UsageEventEntity {}

export class CreateCustomerDto {
  @ApiProperty({ example: 'Acme AI' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiProperty({ enum: ['FREE', 'BASIC', 'PRO'], example: 'BASIC' })
  @IsIn(['FREE', 'BASIC', 'PRO'])
  plan: PricingTier;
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
  @IsEnum(UsageEventTypeValues)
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
