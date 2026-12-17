import type {
  BillCheckView,
  DeletedView,
  DismissalView,
  FeedItemView,
  MarginsView,
  NeedsView,
  PlanChangeView,
  PriceView,
  TimelineView,
} from '../api/generated/models';

/**
 * Everything the screens read and do, behind one interface. `api` talks to a
 * Meter backend; `browser` keeps a seeded store in this browser for a demo
 * with no server. Both lean on the same `meter-core` math.
 */
export interface MeterSource {
  readonly kind: 'api' | 'browser';
  /** Resolves when the key is right, rejects with a 401 ApiError when not. */
  signIn(adminKey: string): Promise<void>;
  margins(month: string): Promise<MarginsView>;
  needs(month: string): Promise<NeedsView>;
  feed(limit: number): Promise<FeedItemView[]>;
  leaveForNow(customerId: string, month: string): Promise<DismissalView>;
  undoLeave(dismissalId: string): Promise<DeletedView>;
  changePlan(customerId: string, planId: string): Promise<PlanChangeView>;
  cancelPlanChange(customerId: string): Promise<PlanChangeView>;
  timeline(customerId: string, month: string): Promise<TimelineView>;
  prices(): Promise<PriceView[]>;
  billCheck(month: string): Promise<BillCheckView>;
  enterBill(month: string, amount: number): Promise<BillCheckView>;
}
