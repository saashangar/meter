import { Injectable, NotFoundException } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DrizzleService } from '../drizzle/drizzle.service';
import { customers, customerUsageSummaries } from '../drizzle/schema';
import { PricingTier } from './dto/index.dto';
import { getNextPeriodEndDate } from './period';

const publicColumns = {
  id: customers.id,
  name: customers.name,
  plan: customers.plan,
};

@Injectable()
export class CustomerRepository {
  constructor(private readonly db: DrizzleService) {}

  getAll() {
    return this.db.conn
      .select(publicColumns)
      .from(customers)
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

  async create(name: string, plan: PricingTier, apiKeyHash: string) {
    return await this.db.conn.transaction(async (tx) => {
      const [customer] = await tx
        .insert(customers)
        .values({ name, plan, apiKeyHash } as any)
        .returning(publicColumns);
      const start = new Date();
      await tx.insert(customerUsageSummaries).values({
        customerId: customer.id,
        currentPeriodStart: start,
        currentPeriodEnd: getNextPeriodEndDate(start),
        totalUnits: '0',
      });
      return customer;
    });
  }
}
