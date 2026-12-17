// Display only. Every figure arrives already computed by the API or by
// meter-core; these functions only decide how it reads.

const MINUS = '\u2212';

/** Dollars, with cents unless `cents` is false. */
export function money(dollars: number, cents = true): string {
  const digits = cents ? 2 : 0;
  const text = Math.abs(dollars).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const zero = Number(text.replace(/,/g, '')) === 0;
  return (dollars < 0 && !zero ? MINUS : '') + '$' + text;
}

/** A unit price, as precise as it was set: $0.0077. */
export const unitPrice = (dollars: number) =>
  '$' + dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });

export const count = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

export function duration(ms: number | null): string {
  if (ms === null) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The current calendar month, UTC, as the API counts it: 2026-12. */
export function thisMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  return thisMonth(new Date(Date.UTC(y, m - 1 + by, 1)));
}

export const monthName = (month: string) => MONTHS[Number(month.slice(5)) - 1];
export const monthTitle = (month: string) => `${monthName(month)} ${month.slice(0, 4)}`;

/** 1 Dec 2026 */
export function niceDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** "Today, 17 December", "Yesterday, 16 December", "Monday, 14 December" */
export function dayTitle(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const ago = Math.round((day(now) - day(d)) / 86_400_000);
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (ago === 0) return `Today, ${date}`;
  if (ago === 1) return `Yesterday, ${date}`;
  return `${d.toLocaleDateString('en-US', { weekday: 'long' })}, ${date}`;
}

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** provider item keys read as words: speech_to_text → Speech to text */
export const itemName = (item: string) => {
  const t = item.replace(/[_.:-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** "Molly, Chatty and Patch" */
export function andList(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
