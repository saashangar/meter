/** A calendar month in UTC, as [start, end). `month` is YYYY-MM. */
export function monthRange(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
    throw new Error(`Not a month (YYYY-MM): ${month}`);
  }
  const year = Number(match[1]);
  const index = Number(match[2]) - 1;
  return {
    start: new Date(Date.UTC(year, index, 1)),
    end: new Date(Date.UTC(year, index + 1, 1)),
  };
}

/** The YYYY-MM of a moment, in UTC. */
export const monthOf = (at: Date | string) =>
  new Date(at).toISOString().slice(0, 7);
