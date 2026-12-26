import { ApiProperty } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  AgentKind,
  AgentKindValues,
  CostKind,
  CostKindValues,
  ITEM_KEY,
  Outcome,
  OutcomeValues,
  ReportFormat,
  ReportFormatValues,
  ReportStatus,
  ReportStatusValues,
  UsageEventType,
  UsageEventTypeValues,
} from './index.dto';

// Response shapes. Every controller method declares one, so the generated
// client knows what comes back. Money is in dollars, as numbers.

// ========== Cost ==========
export class CostLineView {
  @ApiProperty({ example: 'telephony' })
  item: string;

  @ApiProperty({ enum: CostKindValues })
  kind: CostKind;

  @ApiProperty({ example: 4.5, nullable: true, type: Number })
  units: number | null;

  @ApiProperty({ example: 0.0585 })
  amount: number;

  @ApiProperty({
    example: 0.013,
    nullable: true,
    type: Number,
    description: 'The unit price used. Null when the sender gave the amount.',
  })
  unitPrice: number | null;

  @ApiProperty({ nullable: true, type: String })
  priceId: string | null;

  @ApiProperty({
    nullable: true,
    type: Date,
    description: 'The date the price used took effect',
  })
  priceEffectiveFrom: Date | null;
}

export class CostRollupView {
  @ApiProperty({ example: 0.52065 })
  total: number;

  @ApiProperty({ example: 0 })
  setup: number;

  @ApiProperty({ example: 0.52065 })
  running: number;
}

// ========== Events ==========
export class UsageEventRowView {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: 'evt_1042' })
  eventId: string;

  @ApiProperty({ enum: UsageEventTypeValues })
  eventType: UsageEventType;

  @ApiProperty({ example: 5 })
  units: number;

  @ApiProperty({ enum: OutcomeValues })
  outcome: Outcome;

  @ApiProperty()
  timestamp: Date;

  @ApiProperty({ nullable: true, type: String })
  invoiceId: string | null;

  @ApiProperty({ nullable: true, type: Number, example: 251000 })
  durationMs: number | null;

  @ApiProperty({ nullable: true, type: String, example: 'tr_8f3c41e9b7d24a06' })
  traceId: string | null;
}

export class UsageEventView extends UsageEventRowView {
  @ApiProperty({ description: 'True when this event_id was already recorded' })
  duplicate: boolean;

  @ApiProperty({ type: CostRollupView })
  cost: CostRollupView;

  @ApiProperty({ type: [CostLineView] })
  costLines: CostLineView[];
}

export class EventDetailView extends UsageEventRowView {
  @ApiProperty()
  customerId: string;

  @ApiProperty()
  agentId: string;

  @ApiProperty({
    type: CostRollupView,
    description: 'One total, opening into costLines',
  })
  cost: CostRollupView;

  @ApiProperty({ type: [CostLineView] })
  costLines: CostLineView[];
}

// ========== Summary, periods, reports ==========
export class UsageSummaryView {
  @ApiProperty() customerId: string;
  @ApiProperty() customerName: string;
  @ApiProperty() currentPeriodStart: Date;
  @ApiProperty() currentPeriodEnd: Date;
  @ApiProperty({ example: 1250.5 }) totalUnits: number;
  @ApiProperty({ example: 1_420_000 }) totalTokens: number;
  @ApiProperty({ example: 'BASIC' }) currentBillingPlan: string;
  @ApiProperty() includedUnits: number;
  @ApiProperty() overageRate: number;
  @ApiProperty() includedTokens: number;
  @ApiProperty() tokenOveragePerMillion: number;
  @ApiProperty() baseFee: number;
  @ApiProperty() overageUnits: number;
  @ApiProperty() unitOverageFee: number;
  @ApiProperty() overageTokens: number;
  @ApiProperty() tokenOverageFee: number;
  @ApiProperty() overageFee: number;
  @ApiProperty({ example: 34.04 }) totalAmount: number;
  @ApiProperty({ required: false, description: 'Latest report id, if any' })
  jobId?: string;
}

export class CloseBillingView {
  @ApiProperty() invoiceId: string;
  @ApiProperty({ example: 'PENDING' }) status: string;
  @ApiProperty() periodStart: Date;
  @ApiProperty() periodEnd: Date;
  @ApiProperty({ example: 34.04 }) totalAmount: number;
}

export class DeleteUsageView {
  @ApiProperty({ example: 3, description: 'Open events deleted' })
  deleted: number;
}

export class ReportView {
  @ApiProperty() id: string;
  @ApiProperty() customerId: string;
  @ApiProperty({ nullable: true, type: String }) jobId: string | null;
  @ApiProperty({ enum: ReportStatusValues }) status: ReportStatus;
  @ApiProperty({ enum: ReportFormatValues }) format: ReportFormat;
  @ApiProperty({ nullable: true, type: Date }) startDate: Date | null;
  @ApiProperty({ nullable: true, type: Date }) endDate: Date | null;
  @ApiProperty({ nullable: true, type: Date }) createdAt: Date | null;
  @ApiProperty({ nullable: true, type: Date }) completedAt: Date | null;
  @ApiProperty({ nullable: true, type: String }) filePath: string | null;
  @ApiProperty({ nullable: true, type: String }) error: string | null;
}

// ========== Invoices ==========
export class InvoiceLineView {
  @ApiProperty() id: string;
  @ApiProperty() position: number;
  @ApiProperty({ example: 'OVERAGE' }) kind: string;
  @ApiProperty({ example: 'Token overage · 420,000 at $12 per million' })
  description: string;
  @ApiProperty({ nullable: true, type: Number }) quantity: number | null;
  @ApiProperty({ example: 5.04 }) amount: number;
}

export class InvoiceView {
  @ApiProperty() id: string;
  @ApiProperty() customerId: string;
  @ApiProperty({ example: 'ISSUED' }) status: string;
  @ApiProperty() periodStart: Date;
  @ApiProperty() periodEnd: Date;
  @ApiProperty() totalUnits: number;
  @ApiProperty() totalTokens: number;
  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'The plan as it was at close',
  })
  plan: Record<string, unknown>;
  @ApiProperty({ example: 34.04 }) totalAmount: number;
  @ApiProperty({ nullable: true, type: String }) fileKey: string | null;
  @ApiProperty({ nullable: true, type: String }) error: string | null;
  @ApiProperty({ nullable: true, type: Date }) createdAt: Date | null;
  @ApiProperty({ nullable: true, type: Date }) issuedAt: Date | null;
  @ApiProperty({ type: [InvoiceLineView], required: false })
  lines?: InvoiceLineView[];
}

// ========== Agents, plans, customers ==========
export class CreateAgentDto {
  @ApiProperty({ example: 'molly', description: 'Lowercase key, unique' })
  @Matches(ITEM_KEY)
  slug: string;

  @ApiProperty({ example: 'Molly' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @ApiProperty({ enum: AgentKindValues })
  @IsIn(AgentKindValues)
  kind: AgentKind;
}

export class AgentView {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'molly' }) slug: string;
  @ApiProperty({ example: 'Molly' }) name: string;
  @ApiProperty({ enum: AgentKindValues }) kind: AgentKind;
  @ApiProperty({ nullable: true, type: Date }) createdAt: Date | null;
}

export class CreatePlanDto {
  @ApiProperty({
    example: 'BASIC',
    description: 'Key, unique within the agent',
  })
  @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  tier: string;

  @ApiProperty({ example: 'Reception' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @ApiProperty({
    example: 149,
    description: 'Monthly fee in dollars; 0 for pay as you go',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  baseFee: number;

  @ApiProperty({ example: 500 })
  @IsInt()
  @Min(0)
  includedUnits: number;

  @ApiProperty({
    example: 0.25,
    description: 'Dollars per unit past the included ones',
  })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  overageRate: number;

  @ApiProperty({ example: 0, required: false })
  @IsInt()
  @Min(0)
  @IsOptional()
  includedTokens?: number;

  @ApiProperty({ example: 0, required: false })
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @IsOptional()
  tokenOveragePerMillion?: number;
}

export class PlanView {
  @ApiProperty() id: string;
  @ApiProperty() agentId: string;
  @ApiProperty({ example: 'BASIC' }) tier: string;
  @ApiProperty({ nullable: true, type: String }) name: string | null;
  @ApiProperty({ enum: ['monthly', 'usage', 'both'] }) kind:
    'monthly' | 'usage' | 'both';
  @ApiProperty() baseFee: number;
  @ApiProperty() includedUnits: number;
  @ApiProperty() overageRate: number;
  @ApiProperty() includedTokens: number;
  @ApiProperty() tokenOveragePerMillion: number;
}

export class CustomerView {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty({ example: 'BASIC', description: "Tier of the customer's plan" })
  plan: string;
  @ApiProperty() agentId: string;
}

export class CreatedCustomerView extends CustomerView {
  @ApiProperty({ description: 'Shown once. Stored only as a hash.' })
  apiKey: string;
}

// ========== Prices ==========
export class CreatePriceDto {
  @ApiProperty({ example: 'telephony' })
  @Matches(ITEM_KEY)
  item: string;

  @ApiProperty({ example: 'minute' })
  @Matches(/^[a-z][a-z ]{0,23}$/)
  unit: string;

  @ApiProperty({
    example: 0.013,
    description: 'Dollars per unit, up to 9 decimals',
  })
  @IsNumber({ maxDecimalPlaces: 9 })
  @Min(0)
  unitPrice: number;

  @ApiProperty({
    required: false,
    description:
      'When the price takes effect. Defaults to now. Lines already costed keep their price.',
  })
  @IsDateString({ strict: true })
  @IsOptional()
  effectiveFrom?: string;
}

export class PriceView {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'telephony' }) item: string;
  @ApiProperty({ example: 'minute' }) unit: string;
  @ApiProperty({ example: 0.013 }) unitPrice: number;
  @ApiProperty() effectiveFrom: Date;
}

export class CostItemView {
  @ApiProperty({ example: 'telephony' }) item: string;
}

export class CostMixLineView {
  @ApiProperty({ example: 'telephony' }) item: string;
  @ApiProperty({ enum: CostKindValues }) kind: CostKind;
  @ApiProperty({ example: 812.5, description: 'Units of the lines Meter priced' })
  quantity: number;
  @ApiProperty({ example: 0, description: 'Dollars of the lines sent as amounts' })
  amount: number;
}

export class CostMixView {
  @ApiProperty({ example: 812.5, description: 'Usage units of the events that served someone' })
  units: number;
  @ApiProperty({ example: 3 }) customers: number;
  @ApiProperty({ type: [CostMixLineView] }) lines: CostMixLineView[];
}

// ========== Margins ==========
export class MarginQuery {
  @ApiProperty({ example: '2026-11', description: 'Calendar month, UTC' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month: string;
}

class MarginFigures {
  @ApiProperty({ description: "Plan price for the month's usage" })
  charged: number;
  @ApiProperty() setupCost: number;
  @ApiProperty() runningCost: number;
  @ApiProperty() cost: number;
  @ApiProperty({ description: 'charged minus cost' }) keep: number;
  @ApiProperty() losing: boolean;
  @ApiProperty({ description: 'Amount lost, 0 when not losing' }) loss: number;
  @ApiProperty() setupPaidBack: boolean;
}

export class CustomerMarginView extends MarginFigures {
  @ApiProperty() customerId: string;
  @ApiProperty() customerName: string;
  @ApiProperty() agentId: string;
  @ApiProperty() agentName: string;
  @ApiProperty({ example: 'BASIC' }) plan: string;
}

export class AgentMarginView extends MarginFigures {
  @ApiProperty() agentId: string;
  @ApiProperty() agentName: string;
  @ApiProperty({ enum: AgentKindValues }) kind: AgentKind;
  @ApiProperty() customers: number;
}

export class LosingCustomerView {
  @ApiProperty() customerId: string;
  @ApiProperty() customerName: string;
  @ApiProperty() agentName: string;
  @ApiProperty({ example: 413.5 }) loss: number;
}

export class MarginsView {
  @ApiProperty({ example: '2026-11' }) month: string;
  @ApiProperty({ type: [CustomerMarginView] }) customers: CustomerMarginView[];
  @ApiProperty({ type: [AgentMarginView] }) agents: AgentMarginView[];
  @ApiProperty({
    type: [LosingCustomerView],
    description: 'Customers costing more than they pay, biggest loss first',
  })
  losing: LosingCustomerView[];
}
