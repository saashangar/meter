import type { MeterSource } from './source';

/**
 * A demo with no server: a seeded store in localStorage, run through the same
 * `meter-core` math as the API. Not built yet; every call says so.
 */
export function browserSource(): MeterSource {
  const notYet = (): never => {
    throw new Error('The in-browser demo store is not built yet. Use the api source.');
  };
  return {
    kind: 'browser',
    signIn: async () => notYet(),
    margins: async () => notYet(),
    needs: async () => notYet(),
    feed: async () => notYet(),
    leaveForNow: async () => notYet(),
    undoLeave: async () => notYet(),
    changePlan: async () => notYet(),
    cancelPlanChange: async () => notYet(),
    timeline: async () => notYet(),
    prices: async () => notYet(),
    billCheck: async () => notYet(),
    enterBill: async () => notYet(),
  };
}
