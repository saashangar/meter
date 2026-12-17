import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsUUID, Matches, Max, Min } from 'class-validator';
import {
  DecisionValue,
  DecisionValues,
  LeverPullView,
  LeverStateView,
} from '../brake/brake.dto';
import { AgentKind, AgentKindValues } from '../usage/dto/index.dto';
import {
  CostLineView,
  CostRollupView,
  CustomerMarginView,
  UsageEventRowView,
} from '../usage/dto/views.dto';

// Shapes the founder's dashboard reads. Numbers and labels only.

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class MonthQuery {
  @ApiProperty({ example: '2026-12', description: 'Calendar month, UTC' })
  @Matches(MONTH)
  month: string;
}

export class FeedQuery {
  @ApiProperty({ example: 7, minimum: 1, maximum: 50 })
  @IsNumber()
  @Min(1)
  @Max(50)
  limit: number;
}

export class WhoAmIView {
  @ApiProperty({ example: true }) admin: boolean;
  @ApiProperty({
    required: false,
    example: 'demo-1a2b3c4d',
    description: 'Which demo data set this database was seeded from',
  })
  demoFixture?: string;
}

export class PlanRefView {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'SCALE' }) tier: string;
  @ApiProperty({ nullable: true, type: String, example: 'Scale' }) name:
    string | null;
}

export class FeedItemView {
  @ApiProperty() id: string;
  @ApiProperty() customerId: string;
  @ApiProperty() customerName: string;
  @ApiProperty() agentId: string;
  @ApiProperty() agentName: string;
  @ApiProperty({ enum: AgentKindValues }) agentKind: AgentKind;
  @ApiProperty({ example: 'booked' }) outcome: string;
  @ApiProperty() timestamp: Date;
  @ApiProperty({ example: 0.52065 }) cost: number;
}

export class SuggestedPlanView extends PlanRefView {
  @ApiProperty({
    example: 499,
    description: "What this month's usage would be charged on it",
  })
  charged: number;
}

export class NeedView extends CustomerMarginView {
  @ApiProperty({ enum: AgentKindValues }) agentKind: AgentKind;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Set when left for now this month',
  })
  dismissalId: string | null;
  @ApiProperty({
    type: PlanRefView,
    nullable: true,
    description: 'A plan change waiting for the next period',
  })
  nextPlan: PlanRefView | null;
  @ApiProperty({
    type: SuggestedPlanView,
    nullable: true,
    description:
      'Another plan of the same agent that would cover more of the cost',
  })
  suggestedPlan: SuggestedPlanView | null;
  @ApiProperty({
    enum: ['loss', 'setup'],
    description:
      'loss: losing money. setup: setup work that could run less often',
  })
  kind: 'loss' | 'setup';
  @ApiProperty({ enum: DecisionValues, description: 'Where their cap stands' })
  decision: DecisionValue;
  @ApiProperty({
    type: [LeverStateView],
    description: 'Switched-on levers that apply to this need',
  })
  levers: LeverStateView[];
}

export class NeedsView {
  @ApiProperty({ example: '2026-12' }) month: string;
  @ApiProperty({
    type: [NeedView],
    description: 'Customers losing you money, biggest loss first',
  })
  needs: NeedView[];
}

export class CreateDismissalDto {
  @ApiProperty() @IsUUID() customerId: string;
  @ApiProperty({ example: '2026-12' }) @Matches(MONTH) month: string;
}

export class DismissalView {
  @ApiProperty() id: string;
  @ApiProperty() customerId: string;
  @ApiProperty({ example: '2026-12' }) month: string;
}

export class DeletedView {
  @ApiProperty() id: string;
  @ApiProperty({ description: 'False when there was nothing to delete' })
  deleted: boolean;
}

export class PlanChangeDto {
  @ApiProperty({ description: 'A plan of the same agent' })
  @IsUUID()
  planId: string;
}

export class PlanChangeView {
  @ApiProperty() customerId: string;
  @ApiProperty({ type: PlanRefView }) currentPlan: PlanRefView;
  @ApiProperty({ type: PlanRefView, nullable: true })
  nextPlan: PlanRefView | null;
  @ApiProperty({
    description:
      'When the next plan starts: the first moment of the next period',
  })
  startsAt: Date;
}

export class TimelineEventView extends UsageEventRowView {
  @ApiProperty({ type: CostRollupView }) cost: CostRollupView;
  @ApiProperty({ type: [CostLineView] }) costLines: CostLineView[];
}

export class CapChangeView {
  @ApiProperty() id: string;
  @ApiProperty({ enum: DecisionValues }) from: DecisionValue;
  @ApiProperty({ enum: DecisionValues }) to: DecisionValue;
  @ApiProperty({
    example: 160.2,
    description: 'Spend when it changed, as the cap measures it',
  })
  spent: number;
  @ApiProperty() at: Date;
}

export class TimelineView extends CustomerMarginView {
  @ApiProperty({ example: '2026-12' }) month: string;
  @ApiProperty({ enum: AgentKindValues }) agentKind: AgentKind;
  @ApiProperty({ type: PlanRefView }) currentPlan: PlanRefView;
  @ApiProperty({ type: PlanRefView, nullable: true })
  nextPlan: PlanRefView | null;
  @ApiProperty({
    type: [TimelineEventView],
    description: "The month's events, newest first, up to 200",
  })
  events: TimelineEventView[];
  @ApiProperty({
    type: [CapChangeView],
    description: 'Cap state changes, newest first',
  })
  changes: CapChangeView[];
  @ApiProperty({
    type: [LeverPullView],
    description: 'Lever pulls, newest first',
  })
  pulls: LeverPullView[];
}

export class ProviderBillDto {
  @ApiProperty({
    example: 3230,
    description: 'What your providers billed for the month, in dollars',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100_000_000)
  amount: number;
}

export class BillCheckView {
  @ApiProperty({ example: '2026-11' }) month: string;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'What you entered; null until you do',
  })
  bill: number | null;
  @ApiProperty({
    example: 3118.42,
    description: "Meter's cost total for the month",
  })
  meter: number;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'meter minus bill',
  })
  gap: number | null;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'The gap as a share of the bill, 0.035 = 3.5 %',
  })
  gapShare: number | null;
  @ApiProperty({
    nullable: true,
    type: Boolean,
    description: 'Within 1 % of the bill',
  })
  match: boolean | null;
}
