/**
 * Billing periods follow calendar months, in UTC. A period ends at the last
 * millisecond of the month it starts in. A new customer's first period starts
 * at signup, so it covers the rest of that month.
 */
export function getNextPeriodEndDate(startDate: Date): Date {
  // day 1 of the following month, minus 1 ms; month 12 rolls into next year
  return new Date(
    Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, 1) - 1,
  );
}

/** The period that begins right after one ending at `previousEnd`. */
export function getFollowingPeriod(previousEnd: Date) {
  const start = new Date(previousEnd.getTime() + 1);
  return { start, end: getNextPeriodEndDate(start) };
}
