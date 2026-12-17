import {
  consoleBillCheck,
  consoleCancelPlanChange,
  consoleChangePlan,
  consoleDismiss,
  consoleEnterBill,
  consoleFeed,
  consoleNeeds,
  consoleTimeline,
  consoleUndismiss,
  consoleWhoami,
} from '../api/generated/console/console';
import { costMargins, costPrices } from '../api/generated/cost/cost';
import type { MeterSource } from './source';

/** Reads and writes through the Meter API, as the admin. */
export function apiSource(adminKey: () => string | null): MeterSource {
  const as = (key = adminKey()): RequestInit => ({
    headers: key ? { 'x-admin-key': key } : {},
  });
  return {
    kind: 'api',
    signIn: async (key) => {
      await consoleWhoami(as(key));
    },
    margins: async (month) => (await costMargins({ month }, as())).data,
    needs: async (month) => (await consoleNeeds({ month }, as())).data,
    feed: async (limit) => (await consoleFeed({ limit }, as())).data,
    leaveForNow: async (customerId, month) =>
      (await consoleDismiss({ customerId, month }, as())).data,
    undoLeave: async (id) => (await consoleUndismiss(id, as())).data,
    changePlan: async (customerId, planId) =>
      (await consoleChangePlan(customerId, { planId }, as())).data,
    cancelPlanChange: async (customerId) =>
      (await consoleCancelPlanChange(customerId, as())).data,
    timeline: async (customerId, month) =>
      (await consoleTimeline(customerId, { month }, as())).data,
    prices: async () => (await costPrices(as())).data,
    billCheck: async (month) => (await consoleBillCheck(month, as())).data,
    enterBill: async (month, amount) =>
      (await consoleEnterBill(month, { amount }, as())).data,
  };
}
