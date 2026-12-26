import { adminCreate } from '../api/generated/admin/admin';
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
import {
  brakeCap,
  brakeCaps,
  brakeLeverList,
  brakeLeverState,
  brakePull,
  brakeRemoveCap,
  brakeSetCap,
  brakeSettingsGet,
  brakeSettingsPut,
  brakeToggle,
  brakeUndoPull,
} from '../api/generated/brake/brake';
import {
  buyerAdminLinkGet,
  buyerAdminLinkIssue,
  buyerAdminLinkRevoke,
  buyerAdminPreview,
} from '../api/generated/buyer/buyer';
import { usageRecord } from '../api/generated/usage/usage';
import { testEvent } from 'meter-core';
import { costAddPrice, costItems, costMargins, costMix, costPrices } from '../api/generated/cost/cost';
import { forecastForecasts, forecastRemoveWatch, forecastSetWatch } from '../api/generated/forecast/forecast';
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
    createCustomer: async (dto) => (await adminCreate(dto, as())).data,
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
    sendTestEvent: async (_customerId, apiKey) => {
      await usageRecord(testEvent(Date.now().toString(36)), { headers: { 'x-api-key': apiKey } });
    },
    prices: async () => (await costPrices(as())).data,
    addPrice: async (dto) => (await costAddPrice(dto, as())).data,
    costItems: async () => (await costItems(as())).data.map((i) => i.item),
    costMix: async (agentId) => (await costMix(agentId, as())).data,
    billCheck: async (month) => (await consoleBillCheck(month, as())).data,
    enterBill: async (month, amount) =>
      (await consoleEnterBill(month, { amount }, as())).data,
    caps: async () => (await brakeCaps(as())).data,
    cap: async (id) => (await brakeCap(id, as())).data,
    setCap: async (id, cap) => (await brakeSetCap(id, cap, as())).data,
    removeCap: async (id) => (await brakeRemoveCap(id, as())).data,
    levers: async () => (await brakeLeverList(as())).data,
    toggleLever: async (key, enabled) => (await brakeToggle(key, { enabled }, as())).data,
    customerLevers: async (id) => (await brakeLeverState(id, as())).data,
    pullLever: async (id, key, to) => (await brakePull(id, key, { to }, as())).data,
    undoPull: async (pullId) => (await brakeUndoPull(pullId, as())).data,
    settings: async () => (await brakeSettingsGet(as())).data,
    saveSettings: async (s) => (await brakeSettingsPut(s, as())).data,
    forecasts: async (asOf) => (await forecastForecasts({ asOf }, as())).data,
    setWatch: async (id, amount) => (await forecastSetWatch(id, { amount }, as())).data,
    removeWatch: async (id) => (await forecastRemoveWatch(id, as())).data,
    buyerPreview: async (id) => (await buyerAdminPreview(id, as())).data,
    buyerLink: async (id) => (await buyerAdminLinkGet(id, as())).data,
    issueBuyerLink: async (id) => (await buyerAdminLinkIssue(id, as())).data,
    revokeBuyerLink: async (id) => (await buyerAdminLinkRevoke(id, as())).data,
  };
}
