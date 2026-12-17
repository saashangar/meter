import {
  Controller,
  Delete,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { monthOf, monthRange } from 'meter-core';
import { hashApiKey } from '../../auth/api-key';
import { AdminOnly, Public } from '../../auth/decorators';
import { CostModule } from '../cost/cost.module';
import { CostRepository } from '../cost/cost.repository';
import { DrizzleService } from '../drizzle/drizzle.service';
import {
  agents,
  billingPlans,
  buyerLinks,
  costLines,
  customers,
  usageEvents,
} from '../drizzle/schema';
import { HooksModule, SettingsRepository } from '../hooks/hooks.module';

// The page a founder's customer (the buyer) opens from a link: what the
// agent did for them and their bill. Rule: the buyer never sees cost, margin,
// providers or prices. The view below is built field by field from a
// whitelist, so nothing reaches it by being forgotten.

export class BuyerRowView {
  @ApiProperty() at: Date;
  @ApiProperty({ required: false, example: 252000 }) durationMs?: number;
  @ApiProperty({ example: 'booked' }) outcome: string;
}

export class BuyerBillView {
  @ApiProperty({
    example: 149,
    description: 'What they are charged this month so far',
  })
  amount: number;
  @ApiProperty({ example: 'Reception' }) planName: string;
  @ApiProperty({
    example: 0,
    description: 'Units the plan includes; 0 for a flat plan',
  })
  includedUnits: number;
  @ApiProperty({ example: 1304.05 }) usedUnits: number;
}

export class BuyerView {
  @ApiProperty({
    required: false,
    example: 'Brightline Voice',
    description: "The founder's brand",
  })
  brandName?: string;
  @ApiProperty({ example: "Doug's Dental" }) customerName: string;
  @ApiProperty({ example: '2026-12' }) month: string;
  @ApiProperty({ example: 'voice' }) agentKind: string;
  @ApiProperty({ example: 312, description: 'Calls, chats or runs handled' })
  handled: number;
  @ApiProperty({ example: 41 }) booked: number;
  @ApiProperty({ example: 268 }) resolved: number;
  @ApiProperty({ example: 3 }) failed: number;
  @ApiProperty({ type: BuyerBillView }) bill: BuyerBillView;
  @ApiProperty({ type: [BuyerRowView], description: 'Latest 20, newest first' })
  recent: BuyerRowView[];
  @ApiProperty({
    type: [BuyerRowView],
    description: 'Latest 20 booked, newest first',
  })
  recentBooked: BuyerRowView[];
}

export class BuyerLinkView {
  @ApiProperty() customerId: string;
  @ApiProperty({
    required: false,
    description: 'Only when the link is made; Meter keeps a hash',
  })
  token?: string;
  @ApiProperty({ required: false }) createdAt?: Date;
  @ApiProperty() live: boolean;
}

const row = (e: {
  timestamp: Date | null;
  durationMs: number | null;
  outcome: string;
}): BuyerRowView => ({
  at: e.timestamp!,
  outcome: e.outcome,
  ...(e.durationMs !== null ? { durationMs: e.durationMs } : {}),
});

@Injectable()
export class BuyerService {
  constructor(
    private readonly db: DrizzleService,
    private readonly cost: CostRepository,
    private readonly settings: SettingsRepository,
  ) {}

  async view(customerId: string): Promise<BuyerView> {
    const month = monthOf(new Date());
    const { start, end } = monthRange(month);
    const [c] = await this.db.conn
      .select({
        name: customers.name,
        kind: agents.kind,
        planName: billingPlans.name,
        planTier: billingPlans.tier,
        included: billingPlans.includedUnits,
      })
      .from(customers)
      .innerJoin(agents, eq(agents.id, customers.agentId))
      .innerJoin(billingPlans, eq(billingPlans.id, customers.planId))
      .where(eq(customers.id, customerId));
    if (!c) throw new NotFoundException('Customer not found');
    // work done for them: setup work (a site re-read, say) is the founder's, not theirs
    const inMonth = and(
      eq(usageEvents.customerId, customerId),
      gte(usageEvents.timestamp, start),
      lt(usageEvents.timestamp, end),
      sql`not exists (select 1 from ${costLines} where ${costLines.usageEventId} = ${usageEvents.id} and ${costLines.kind} = 'setup')`,
    );
    const [counts] = await this.db.conn
      .select({
        handled: sql<string>`count(*)`,
        booked: sql<string>`count(*) filter (where ${usageEvents.outcome} = 'booked')`,
        resolved: sql<string>`count(*) filter (where ${usageEvents.outcome} = 'resolved')`,
        failed: sql<string>`count(*) filter (where ${usageEvents.outcome} = 'failed')`,
        units: sql<string>`coalesce(sum(${usageEvents.units}), 0)`,
      })
      .from(usageEvents)
      .where(inMonth);
    const pick = {
      timestamp: usageEvents.timestamp,
      durationMs: usageEvents.durationMs,
      outcome: usageEvents.outcome,
    };
    const recent = await this.db.conn
      .select(pick)
      .from(usageEvents)
      .where(inMonth)
      .orderBy(desc(usageEvents.timestamp))
      .limit(20);
    const recentBooked = await this.db.conn
      .select(pick)
      .from(usageEvents)
      .where(and(inMonth, eq(usageEvents.outcome, 'booked')))
      .orderBy(desc(usageEvents.timestamp))
      .limit(20);
    // what they are charged comes from the same math as the founder's view; only that figure crosses over
    const charged =
      (await this.cost.margins(month)).customers.find(
        (m) => m.customerId === customerId,
      )?.charged ?? 0;
    const brandName = await this.settings.get('brand_name');
    return {
      ...(brandName ? { brandName } : {}),
      customerName: c.name,
      month,
      agentKind: c.kind,
      handled: Number(counts.handled),
      booked: Number(counts.booked),
      resolved: Number(counts.resolved),
      failed: Number(counts.failed),
      bill: {
        amount: charged,
        planName: c.planName ?? c.planTier,
        includedUnits: c.included,
        usedUnits: Number(counts.units),
      },
      recent: recent.map(row),
      recentBooked: recentBooked.map(row),
    };
  }

  async byToken(token: string | undefined) {
    if (!token) throw new UnauthorizedException('This link is not valid');
    const [link] = await this.db.conn
      .select()
      .from(buyerLinks)
      .where(eq(buyerLinks.tokenHash, hashApiKey(token)));
    if (!link) throw new UnauthorizedException('This link is not valid');
    return this.view(link.customerId);
  }

  async link(customerId: string): Promise<BuyerLinkView> {
    const [c] = await this.db.conn
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.id, customerId));
    if (!c) throw new NotFoundException('Customer not found');
    const [link] = await this.db.conn
      .select()
      .from(buyerLinks)
      .where(eq(buyerLinks.customerId, customerId));
    return link
      ? { customerId, live: true, createdAt: link.createdAt }
      : { customerId, live: false };
  }

  /** A new link. The old one, if any, stops working in the same statement. */
  async issue(customerId: string): Promise<BuyerLinkView> {
    await this.link(customerId);
    const token = randomBytes(24).toString('base64url');
    const values = {
      customerId,
      tokenHash: hashApiKey(token),
      createdAt: new Date(),
    };
    await this.db.conn
      .insert(buyerLinks)
      .values(values)
      .onConflictDoUpdate({ target: buyerLinks.customerId, set: values });
    return { customerId, token, live: true, createdAt: values.createdAt };
  }

  async revoke(customerId: string): Promise<BuyerLinkView> {
    await this.link(customerId);
    await this.db.conn
      .delete(buyerLinks)
      .where(eq(buyerLinks.customerId, customerId));
    return { customerId, live: false };
  }
}

/** What the buyer's link fetches. No login: the token is the key. */
@ApiTags('Buyer')
@Controller('v1/buyer')
export class BuyerController {
  constructor(private readonly buyer: BuyerService) {}

  @Get()
  @Public()
  @ApiHeader({ name: 'x-buyer-token', required: true })
  @ApiOperation({
    summary:
      'This month for the customer whose link this is. No cost, margin, provider or price.',
  })
  @ApiOkResponse({ type: BuyerView })
  view(
    @Headers('x-buyer-token') token: string | undefined,
  ): Promise<BuyerView> {
    return this.buyer.byToken(token);
  }
}

/** The founder's side of buyer links. Admin key only. */
@ApiTags('Buyer')
@Controller('v1/admin/customers/:id')
@AdminOnly()
export class BuyerAdminController {
  constructor(private readonly buyer: BuyerService) {}

  @Get('buyer-view')
  @ApiOperation({
    summary: 'See what the customer sees: the same view their link fetches',
  })
  @ApiOkResponse({ type: BuyerView })
  preview(@Param('id', ParseUUIDPipe) id: string): Promise<BuyerView> {
    return this.buyer.view(id);
  }

  @Get('buyer-link')
  @ApiOperation({ summary: 'Whether the customer has a live link' })
  @ApiOkResponse({ type: BuyerLinkView })
  linkGet(@Param('id', ParseUUIDPipe) id: string): Promise<BuyerLinkView> {
    return this.buyer.link(id);
  }

  @Post('buyer-link')
  @ApiOperation({
    summary:
      'Make a new link; the old one stops working at once. The token is shown only here.',
  })
  @ApiCreatedResponse({ type: BuyerLinkView })
  linkIssue(@Param('id', ParseUUIDPipe) id: string): Promise<BuyerLinkView> {
    return this.buyer.issue(id);
  }

  @Delete('buyer-link')
  @ApiOperation({ summary: 'Revoke the link' })
  @ApiOkResponse({ type: BuyerLinkView })
  linkRevoke(@Param('id', ParseUUIDPipe) id: string): Promise<BuyerLinkView> {
    return this.buyer.revoke(id);
  }
}

@Module({
  imports: [CostModule, HooksModule],
  controllers: [BuyerController, BuyerAdminController],
  providers: [BuyerService],
})
export class BuyerModule {}
