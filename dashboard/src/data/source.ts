import type {
  BillCheckView,
  BuyerLinkView,
  BuyerView,
  CapListView,
  CapStatusView,
  CustomerLeversView,
  LeverListView,
  LeverPullView,
  SetCapDto,
  SettingsDto,
  SettingsView,
  DeletedView,
  DismissalView,
  FeedItemView,
  MarginsView,
  NeedsView,
  PlanChangeView,
  PriceView,
  TimelineView,
} from '../api/generated/models';

export interface DemoControls {
  /** A new customer makes their first call. Null once everyone has walked in. */
  arrive(): Promise<FeedItemView | null>;
  /** Whether someone has walked in since the last reset */
  arrived(): boolean;
  /** Back to the seeded demo */
  reset(): void;
}

/**
 * Everything the screens read and do, behind one interface. `api` talks to a
 * Meter backend; `browser` keeps a seeded store in this browser for a demo
 * with no server. Both lean on the same `meter-core` math.
 */
export interface MeterSource {
  readonly kind: 'api' | 'browser';
  /** Only the in-browser demo has these */
  readonly demo?: DemoControls;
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

  // the brake: caps the founder sets, and levers the founder's app declared
  caps(): Promise<CapListView>;
  cap(customerId: string): Promise<CapStatusView>;
  setCap(customerId: string, cap: SetCapDto): Promise<CapStatusView>;
  removeCap(customerId: string): Promise<CapStatusView>;
  levers(): Promise<LeverListView>;
  toggleLever(key: LeverKey, enabled: boolean): Promise<LeverListView>;
  customerLevers(customerId: string): Promise<CustomerLeversView>;
  pullLever(customerId: string, key: LeverKey, to: string): Promise<LeverPullView>;
  undoPull(pullId: string): Promise<LeverPullView>;
  settings(): Promise<SettingsView>;
  saveSettings(settings: SettingsDto): Promise<SettingsView>;

  // what the founder's customer sees
  buyerPreview(customerId: string): Promise<BuyerView>;
  buyerLink(customerId: string): Promise<BuyerLinkView>;
  issueBuyerLink(customerId: string): Promise<BuyerLinkView>;
  revokeBuyerLink(customerId: string): Promise<BuyerLinkView>;
}

export type LeverKey = 'model' | 'reread' | 'pause';
