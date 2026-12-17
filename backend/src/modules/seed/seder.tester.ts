// src/database/seeders/usage-test-seeder.ts
import { Injectable } from '@nestjs/common';
import { DrizzleService } from '../drizzle/drizzle.service';
import { billingPlans } from '../drizzle/schema';
import { hashApiKey } from '../../auth/api-key';
import { requireEnv } from '../../env';
import { CustomerRepository } from '../usage/customers.repository';

@Injectable()
export class UsageTestSeeder {
  constructor(
    private readonly db: DrizzleService,
    private readonly customers: CustomerRepository,
  ) {}

  async seedTestData() {
    console.log('🌱 Seeding test data...');

    // Process one entity at a time to reduce memory usage
    try {
      // 1. Billing Plans
      await this.upsertBillingPlan({
        name: 'Free Plan',
        tier: 'FREE',
        description: 'Free tier with basic usage',
        baseFee: '0.00',
        includedUnits: 100,
        overageRate: '0.01',
        includedTokens: 100000,
        tokenOveragePerMillion: '15',
        isActive: true,
      });

      await this.upsertBillingPlan({
        name: 'Basic Plan',
        tier: 'BASIC',
        description: 'Basic plan for small teams',
        baseFee: '29.00',
        includedUnits: 1000,
        overageRate: '0.008',
        includedTokens: 1000000,
        tokenOveragePerMillion: '12',
        isActive: true,
      });

      await this.upsertBillingPlan({
        name: 'Pro Plan',
        tier: 'PRO',
        description: 'Professional plan for growing businesses',
        baseFee: '39.00',
        includedUnits: 5000,
        overageRate: '0.005',
        includedTokens: 500000,
        tokenOveragePerMillion: '12',
        isActive: true,
      });

      console.log('Billing plans upserted');
      if (requireEnv('SEED_DEMO') === 'false') return;

      // 2. Demo customers. Local keys only; production refuses to seed them.
      const key = requireEnv('DEMO_API_KEY');
      await this.addDemoCustomer('Atlas AI', 'BASIC', key);
      await this.addDemoCustomer('Draft Studio', 'BASIC', `${key}-draft`);
      await this.addDemoCustomer('Vector Labs', 'PRO', `${key}-vector`);
      console.log('Demo customers ready');
    } catch (error) {
      console.error('Seeding failed:', error);
      throw error;
    }
  }

  private async addDemoCustomer(
    name: string,
    plan: 'BASIC' | 'PRO',
    apiKey: string,
  ) {
    const hash = hashApiKey(apiKey);
    if (await this.customers.findByApiKeyHash(hash)) return;
    await this.customers.create(name, plan, hash);
  }

  private async upsertBillingPlan(data) {
    return (
      await this.db.conn
        .insert(billingPlans)
        .values(data)
        .onConflictDoUpdate({
          target: billingPlans.tier,
          set: data,
        })
        .returning()
    )[0];
  }
}
