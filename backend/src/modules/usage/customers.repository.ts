import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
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

  /** A customer on one of its agent's plans, with its first period open. */
  async create(
    name: string,
    tier: string,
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
      const [plan] = await tx
        .select({ id: billingPlans.id })
        .from(billingPlans)
        .where(
          and(eq(billingPlans.agentId, agent.id), eq(billingPlans.tier, tier)),
        );
      if (!plan) {
        throw new UnprocessableEntityException(
          `The agent has no plan with tier ${tier}`,
        );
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
      return { ...customer, plan: tier, agentId: agent.id };
    });
  }
}
