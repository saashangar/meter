import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { OWN_PLAN_NAMES, OWN_TIER, planFigures, type Pay } from 'meter-core';
import { DEFAULT_AGENT_SLUG } from '../agents/default-agent';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  agents,
  billingPlans,
  customers,
  customerUsageSummaries,
} from '../drizzle/schema';
import { getNextPeriodEndDate } from './period';

const publicColumns = {
  id: customers.id,
  name: customers.name,
  plan: billingPlans.tier,
  agentId: customers.agentId,
};

@Injectable()
export class CustomerRepository {
  constructor(private readonly db: DrizzleService) {}

  getAll() {
    return this.db.conn
      .select(publicColumns)
      .from(customers)
      .innerJoin(billingPlans, eq(billingPlans.id, customers.planId))
      .orderBy(asc(customers.name));
  }

  async findById(id: string) {
    const customer = await this.db.conn.query.customers.findFirst({
      where: eq(customers.id, id),
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    return customer;
  }

  findByApiKeyHash(hash: string) {
    return this.db.conn.query.customers.findFirst({
      where: eq(customers.apiKeyHash, hash),
    });
  }

  /** A customer on one of its agent's plans, or on their own price, with its first period open. */
  async create(
    name: string,
    terms: { tier: string } | { pay: Pay },
    apiKeyHash: string,
    agentId?: string,
  ) {
    return await this.db.conn.transaction(async (tx) => {
      const [agent] = await tx
        .select({ id: agents.id })
        .from(agents)
        .where(
          agentId
            ? eq(agents.id, agentId)
            : eq(agents.slug, DEFAULT_AGENT_SLUG),
        );
      if (!agent) {
        throw new NotFoundException('Agent not found');
      }
      let plan: { id: string; tier: string } | undefined;
      if ('tier' in terms) {
        [plan] = await tx
          .select({ id: billingPlans.id, tier: billingPlans.tier })
          .from(billingPlans)
          .where(
            and(
              eq(billingPlans.agentId, agent.id),
              eq(billingPlans.tier, terms.tier),
            ),
          );
        if (!plan) {
          throw new UnprocessableEntityException(
            `The agent has no plan with tier ${terms.tier}`,
          );
        }
      } else {
        const figures = planFigures(terms.pay);
        const price = {
          baseFee: figures.baseFee.toFixed(2),
          overageRate: figures.overageRate.toFixed(4),
        };
        const offered = await tx
          .select()
          .from(billingPlans)
          .where(
            and(
              eq(billingPlans.agentId, agent.id),
              eq(billingPlans.isActive, true),
            ),
          );
        plan = offered.find(
          (p) =>
            Number(p.baseFee ?? 0) === figures.baseFee &&
            Number(p.overageRate ?? 0) === figures.overageRate &&
            // what is included only matters when going over it costs something
            (!figures.overageRate ||
              (p.includedUnits ?? 0) === figures.includedUnits) &&
            !Number(p.tokenOveragePerMillion),
        );
        if (!plan) {
          [plan] = await tx
            .insert(billingPlans)
            .values({
              agentId: agent.id,
              tier: OWN_TIER + randomUUID().slice(0, 8).toUpperCase(),
              name: OWN_PLAN_NAMES[terms.pay.how],
              ...price,
              includedUnits: figures.includedUnits,
              isActive: false,
            } as any)
            .returning({ id: billingPlans.id, tier: billingPlans.tier });
        }
      }
      const [customer] = await tx
        .insert(customers)
        .values({ name, agentId: agent.id, planId: plan.id, apiKeyHash })
        .returning({ id: customers.id, name: customers.name });
      const start = new Date();
      await tx.insert(customerUsageSummaries).values({
        customerId: customer.id,
        currentPeriodStart: start,
        currentPeriodEnd: getNextPeriodEndDate(start),
      });
      return { ...customer, plan: plan.tier, agentId: agent.id };
    });
  }
}
