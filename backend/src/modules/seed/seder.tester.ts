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

const DEMO_AGENTS: {
  slug: string;
  name: string;
  kind: AgentKind;
  plans: PlanSeed[];
}[] = [
  {
    slug: 'molly',
    name: 'Molly',
    kind: 'voice',
    plans: [
      {
        tier: 'RECEPTION',
        name: 'Reception',
        baseFee: '149.00',
        includedUnits: 0,
        overageRate: '0',
      },
      {
        tier: 'FLEX',
        name: 'Flex',
        baseFee: '49.00',
        includedUnits: 500,
        overageRate: '0.25',
      },
    ],
  },
  {
    slug: 'chatty',
    name: 'Chatty',
    kind: 'chatbot',
    plans: [
      {
        tier: 'STARTER',
        name: 'Starter',
        baseFee: '99.00',
        includedUnits: 0,
        overageRate: '0',
      },
      {
        tier: 'GO',
        name: 'Pay as you go',
        baseFee: '0',
        includedUnits: 0,
        overageRate: '0.10',
      },
    ],
  },
  {
    slug: 'patch',
    name: 'Patch',
    kind: 'coding',
    plans: [
      {
        tier: 'TEAM',
        name: 'Team',
        baseFee: '299.00',
        includedUnits: 0,
        overageRate: '0',
      },
      {
        tier: 'SCALE',
        name: 'Scale',
        baseFee: '199.00',
        includedUnits: 100,
        overageRate: '2.50',
      },
    ],
  },
];

// Provider prices, from the start of last year so every seeded event has one.
const DEMO_PRICES = [
  { item: 'telephony', unit: 'minute', unitPrice: '0.013' },
  { item: 'speech_to_text', unit: 'minute', unitPrice: '0.0077' },
  { item: 'voice_model', unit: 'minute', unitPrice: '0.045' },
  { item: 'text_to_speech', unit: 'minute', unitPrice: '0.05' },
  { item: 'chat_model', unit: 'chat', unitPrice: '0.021' },
  { item: 'doc_search', unit: 'chat', unitPrice: '0.004' },
  { item: 'site_reread', unit: 'run', unitPrice: '22' },
  { item: 'coding_model', unit: 'run', unitPrice: '1.8' },
];

const voiceCall = (minutes: number) => [
  { item: 'telephony', units: minutes },
  { item: 'speech_to_text', units: minutes },
  { item: 'voice_model', units: minutes },
  { item: 'text_to_speech', units: minutes },
];
const chat = () => [
  { item: 'chat_model', units: 1 },
  { item: 'doc_search', units: 1 },
];

@Injectable()
export class UsageTestSeeder {
  constructor(
    private readonly db: DrizzleService,
    private readonly customers: CustomerRepository,
    private readonly ingest: IngestService,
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
    const year = new Date().getUTCFullYear();
    await this.db.conn
      .insert(prices)
      .values(
        DEMO_PRICES.map((p) => ({
          ...p,
          effectiveFrom: new Date(Date.UTC(year - 1, 0, 1)),
        })),
      )
      .onConflictDoNothing();

    // Local keys only; production refuses to seed demo data.
    const key = requireEnv('DEMO_API_KEY');
    const doug = await this.addCustomer(
      "Doug's Dental",
      ids.molly,
      'RECEPTION',
      key,
    );
    const harbor = await this.addCustomer(
      'Harbor Vet',
      ids.molly,
      'FLEX',
      `${key}-harbor`,
    );
    const rina = await this.addCustomer(
      "Rina's Boutique",
      ids.chatty,
      'STARTER',
      `${key}-rina`,
    );
    const corner = await this.addCustomer(
      'Corner Books',
      ids.chatty,
      'GO',
      `${key}-corner`,
    );
    const koval = await this.addCustomer(
      'Koval Logistics',
      ids.patch,
      'TEAM',
      `${key}-koval`,
    );

    // A little history for each, in this month and last, so the numbers show
    // something. Fixed event ids make a second boot a replay that counts once.
    const now = new Date();
    const at = (monthsAgo: number, day: number) =>
      new Date(
        Math.min(
          Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth() - monthsAgo,
            day,
            15,
          ),
          now.getTime() - 60_000,
        ),
      ).toISOString();
    const send = (customerId: string, dto: CreateUsageEventDto) =>
      this.ingest.createUsageEvent(customerId, dto);

    for (const months of [1, 0]) {
      for (let i = 1; i <= 6; i++) {
        await send(doug, {
          event_id: `seed-${months}-call-${i}`,
          eventType: 'COMPUTE',
          units: 3 + i,
          outcome: i % 3 ? 'booked' : 'resolved',
          timestamp: at(months, i * 2),
          duration_ms: (3 + i) * 60_000 + i * 7_000,
          cost_lines: voiceCall(3 + i),
        });
        await send(harbor, {
          event_id: `seed-${months}-call-${i}`,
          eventType: 'COMPUTE',
          units: 90 + 10 * i,
          outcome: 'booked',
          timestamp: at(months, i * 2),
          duration_ms: (90 + 10 * i) * 60_000,
          cost_lines: voiceCall(90 + 10 * i),
        });
        await send(rina, {
          event_id: `seed-${months}-chat-${i}`,
          eventType: 'API_CALL',
          units: 1,
          outcome: 'resolved',
          timestamp: at(months, i * 3),
          duration_ms: 100_000 + i * 11_000,
          cost_lines: chat(),
        });
        await send(corner, {
          event_id: `seed-${months}-chat-${i}`,
          eventType: 'API_CALL',
          units: 1,
          outcome: i === 4 ? 'failed' : 'resolved',
          timestamp: at(months, i * 3),
          duration_ms: 60_000 + i * 13_000,
          ...(i === 4 ? { trace_id: `tr_corner_${months}_${i}` } : {}),
          cost_lines: chat(),
        });
        // heavy coding runs on a flat plan: the customer who costs more than they pay
        await send(koval, {
          event_id: `seed-${months}-run-${i}`,
          eventType: 'COMPUTE',
          units: 40,
          outcome: i === 5 ? 'failed' : 'resolved',
          timestamp: at(months, i * 2),
          duration_ms: 360_000 + i * 45_000,
          trace_id: `tr_koval_${months}_${i}`,
          cost_lines: [{ item: 'coding_model', units: 40 }],
        });
      }
      await send(rina, {
        event_id: `seed-${months}-reread`,
        eventType: 'API_CALL',
        timestamp: at(months, 1),
        duration_ms: 362_000,
        cost_lines: [{ item: 'site_reread', kind: 'setup', units: 1 }],
      });
    }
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
    return (await this.customers.create(name, tier, hash, agentId)).id;
  }
}
