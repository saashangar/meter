import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { hashApiKey } from '../../auth/api-key';
import { requireEnv } from '../../env';
import { DEFAULT_AGENT_SLUG } from '../agents/default-agent';
import { DrizzleService } from '../drizzle/drizzle.service';
import { agents, billingPlans, prices } from '../drizzle/schema';
import { CustomerRepository } from '../usage/customers.repository';
import { CreateUsageEventDto } from '../usage/dto/index.dto';
import { IngestService } from '../usage/ingest.service';
import {
  DEMO_AGENTS,
  DEMO_CUSTOMERS,
  demoEvents,
  demoPriceRows,
  DEMO_BRAND,
  DEMO_FIXTURE_VERSION,
} from 'meter-core';
import { SettingsRepository } from '../hooks/hooks.module';

type AgentKind = (typeof agents.$inferInsert)['kind'];

interface PlanSeed {
  tier: string;
  name: string;
  baseFee: string;
  includedUnits: number;
  overageRate: string;
  includedTokens?: number;
  tokenOveragePerMillion?: string;
}

// Every figure below is made up for the demo.
const DEFAULT_PLANS: PlanSeed[] = [
  {
    tier: 'FREE',
    name: 'Free Plan',
    baseFee: '0.00',
    includedUnits: 100,
    overageRate: '0.01',
    includedTokens: 100000,
    tokenOveragePerMillion: '15',
  },
  {
    tier: 'BASIC',
    name: 'Basic Plan',
    baseFee: '29.00',
    includedUnits: 1000,
    overageRate: '0.008',
    includedTokens: 1000000,
    tokenOveragePerMillion: '12',
  },
  {
    tier: 'PRO',
    name: 'Pro Plan',
    baseFee: '39.00',
    includedUnits: 5000,
    overageRate: '0.005',
    includedTokens: 500000,
    tokenOveragePerMillion: '12',
  },
];

@Injectable()
export class UsageTestSeeder {
  constructor(
    private readonly db: DrizzleService,
    private readonly customers: CustomerRepository,
    private readonly ingest: IngestService,
    private readonly settings: SettingsRepository,
  ) {}

  /** Safe to run on every boot: nothing seeded twice, nothing seeded changed. */
  async seedTestData() {
    console.log('Seeding');
    const fallback = await this.upsertAgent(
      DEFAULT_AGENT_SLUG,
      'Default agent',
      'other',
    );
    for (const plan of DEFAULT_PLANS) await this.upsertPlan(fallback, plan);
    console.log('Default agent and plans ready');
    if (requireEnv('SEED_DEMO') === 'false') return;

    const now = new Date();
    const ids: Record<string, string> = {};
    for (const agent of DEMO_AGENTS) {
      ids[agent.slug] = await this.upsertAgent(
        agent.slug,
        agent.name,
        agent.kind,
      );
      for (const plan of agent.plans)
        await this.upsertPlan(ids[agent.slug], plan);
    }

    // A price history goes in once per item, dated from the first boot, so
    // later boots never add a row that reprices what was already costed.
    const known = new Set(
      (await this.db.conn.select({ item: prices.item }).from(prices)).map(
        (p) => p.item,
      ),
    );
    const history = demoPriceRows(now).filter((p) => !known.has(p.item));
    if (history.length)
      await this.db.conn.insert(prices).values(history).onConflictDoNothing();

    // Local keys only; production refuses to seed demo data.
    const key = requireEnv('DEMO_API_KEY');
    const customerIds: Record<string, string> = {};
    for (const c of DEMO_CUSTOMERS) {
      customerIds[c.slug] = await this.addCustomer(
        c.name,
        ids[c.agent],
        c.tier,
        c.slug === 'doug' ? key : `${key}-${c.slug}`,
      );
    }

    // Event ids carry their month, so each month seeds once and a second
    // boot is a replay that counts nothing twice.
    for (const { customer, ...event } of demoEvents(now)) {
      await this.ingest.createUsageEvent(
        customerIds[customer],
        event as CreateUsageEventDto,
      );
    }
    // the brand on buyer pages, unless the founder already set one
    if (!(await this.settings.get('brand_name')))
      await this.settings.set('brand_name', DEMO_BRAND);
    // which demo data set this database was seeded from, for the tests to check
    await this.settings.set('demo_fixture', DEMO_FIXTURE_VERSION);
    console.log('Demo agents, customers and events ready');
  }

  private async upsertAgent(slug: string, name: string, kind: AgentKind) {
    await this.db.conn
      .insert(agents)
      .values({ slug, name, kind })
      .onConflictDoNothing();
    const [agent] = await this.db.conn
      .select({ id: agents.id })
      .from(agents)
      .where(eq(agents.slug, slug));
    return agent.id;
  }

  private async upsertPlan(agentId: string, plan: PlanSeed) {
    const exists = await this.db.conn
      .select({ one: sql`1` })
      .from(billingPlans)
      .where(
        and(
          eq(billingPlans.agentId, agentId),
          eq(billingPlans.tier, plan.tier),
        ),
      );
    if (exists.length) return;
    await this.db.conn.insert(billingPlans).values({
      agentId,
      includedTokens: 0,
      tokenOveragePerMillion: '0',
      isActive: true,
      ...plan,
    } as any);
  }

  private async addCustomer(
    name: string,
    agentId: string,
    tier: string,
    apiKey: string,
  ) {
    const hash = hashApiKey(apiKey);
    const existing = await this.customers.findByApiKeyHash(hash);
    if (existing) return existing.id;
    return (await this.customers.create(name, { tier }, hash, agentId)).id;
  }
}
