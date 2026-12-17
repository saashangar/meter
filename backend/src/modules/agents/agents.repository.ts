import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { planKind } from 'meter-core';
import { DrizzleService } from '../drizzle/drizzle.service';
import { agents, billingPlans } from '../drizzle/schema';
import { CreateAgentDto, CreatePlanDto } from '../usage/dto/views.dto';

type PlanRow = typeof billingPlans.$inferSelect;

export function planView(plan: PlanRow) {
  const figures = {
    baseFee: Number(plan.baseFee ?? 0),
    includedUnits: plan.includedUnits ?? 0,
    overageRate: Number(plan.overageRate ?? 0),
    includedTokens: plan.includedTokens,
    tokenOveragePerMillion: Number(plan.tokenOveragePerMillion),
  };
  return {
    id: plan.id,
    agentId: plan.agentId,
    tier: plan.tier,
    name: plan.name,
    kind: planKind(figures),
    ...figures,
  };
}

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class AgentsRepository {
  constructor(private readonly db: DrizzleService) {}

  list() {
    return this.db.conn.select().from(agents).orderBy(asc(agents.createdAt));
  }

  async create(dto: CreateAgentDto) {
    try {
      const [agent] = await this.db.conn.insert(agents).values(dto).returning();
      return agent;
    } catch (error: any) {
      if (error.code === UNIQUE_VIOLATION) {
        throw new ConflictException(`An agent with slug ${dto.slug} exists`);
      }
      throw error;
    }
  }

  async findById(id: string) {
    const [agent] = await this.db.conn
      .select()
      .from(agents)
      .where(eq(agents.id, id));
    if (!agent) throw new NotFoundException('Agent not found');
    return agent;
  }

  async plans(agentId: string) {
    await this.findById(agentId);
    const rows = await this.db.conn
      .select()
      .from(billingPlans)
      .where(eq(billingPlans.agentId, agentId))
      .orderBy(asc(billingPlans.baseFee));
    return rows.map(planView);
  }

  async createPlan(agentId: string, dto: CreatePlanDto) {
    await this.findById(agentId);
    try {
      const [plan] = await this.db.conn
        .insert(billingPlans)
        .values({
          agentId,
          tier: dto.tier,
          name: dto.name,
          baseFee: dto.baseFee.toFixed(2),
          includedUnits: dto.includedUnits,
          overageRate: dto.overageRate.toFixed(4),
          includedTokens: dto.includedTokens ?? 0,
          tokenOveragePerMillion: (dto.tokenOveragePerMillion ?? 0).toFixed(4),
          isActive: true,
        } as any)
        .returning();
      return planView(plan);
    } catch (error: any) {
      if (error.code === UNIQUE_VIOLATION) {
        throw new ConflictException(
          `This agent already has a ${dto.tier} plan`,
        );
      }
      throw error;
    }
  }
}
