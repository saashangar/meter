import FILE from './forecast-model.json';

/**
 * The forecast: given a customer's costs so far this month, will the month
 * cost them far more than they pay? A prediction, never a figure in the
 * books: nothing here touches money math, and nothing it says is counted in
 * what the founder keeps.
 *
 * The model is trained in `ml/` on SYNTHETIC customers and exported to
 * `forecast-model.json`; this file scores it with no Python. `ml/tests`
 * and `test/forecast.test.ts` hold the two to the same numbers.
 */

export type ForecastKind = 'voice' | 'chatbot' | 'coding';
export const FORECAST_KINDS: readonly ForecastKind[] = ['voice', 'chatbot', 'coding'];

interface Tree {
  feature: number[];
  threshold: number[];
  left: number[];
  right: number[];
  value: number[];
}
export type ForecastModel =
  | { kind: 'logistic'; bias: number; weights: number[] }
  | { kind: 'trees'; bias: number; learning_rate: number; trees: Tree[] }
  | { kind: 'pace' }
  | { kind: 'week' };

export interface ForecastFile {
  synthetic: true;
  features: string[];
  settings: { loss_factor: number; min_day: number; recent_days: number; trend_days: number };
  threshold: number;
  model: ForecastModel;
  evaluation: {
    ships: string;
    why: string;
    alert_budget: number;
    warn_days: number;
    [k: string]: unknown;
  };
}

export const FORECAST: ForecastFile = FILE as unknown as ForecastFile;
const S = FORECAST.settings;

function mean(xs: number[]): number {
  let total = 0;
  for (const x of xs) total += x;
  return total / xs.length;
}

function sum(xs: number[]): number {
  let total = 0;
  for (const x of xs) total += x;
  return total;
}

/** The month at the pace so far, over the price. */
export function paceOverPrice(daily: number[], price: number, days: number): number {
  return (sum(daily) / daily.length) * days / price;
}

/** The last 7 days' cost against the 7 before. */
export function weekRatio(daily: number[], price: number, days: number): number {
  const n = daily.length;
  const last = daily.slice(Math.max(0, n - 7));
  const before = daily.slice(Math.max(0, n - 14), Math.max(0, n - 7));
  const floor = (0.01 * price) / days;
  if (!before.length) return 1;
  return (sum(last) / last.length + floor) / (sum(before) / before.length + floor);
}

/** What a day-N snapshot says, in the order the model was trained on. */
export function forecastFeatures(daily: number[], price: number, days: number, kind: ForecastKind): number[] {
  const n = daily.length;
  const spent = sum(daily);
  const k = Math.min(S.recent_days, n);
  const recent = (mean(daily.slice(n - k)) * days) / price;
  let trend = 0;
  if (n > S.trend_days) {
    const floor = (0.01 * price) / days;
    trend = Math.log((mean(daily.slice(n - S.trend_days)) + floor) / (mean(daily.slice(0, n - S.trend_days)) + floor));
  }
  return [
    spent / price,
    (spent / n) * days / price,
    recent,
    trend,
    n / days,
    Math.log(price),
    kind === 'voice' ? 1 : 0,
    kind === 'chatbot' ? 1 : 0,
    kind === 'coding' ? 1 : 0,
  ];
}

/** The model's score for a snapshot: a probability for a model, the rule's number for a baseline. */
export function scoreForecast(model: ForecastModel, x: number[], daily: number[], price: number, days: number): number {
  if (model.kind === 'pace') return paceOverPrice(daily, price, days);
  if (model.kind === 'week') return weekRatio(daily, price, days);
  let z: number;
  if (model.kind === 'logistic') {
    z = model.bias;
    for (let i = 0; i < model.weights.length; i++) z += model.weights[i] * x[i];
  } else {
    let s = 0;
    for (const t of model.trees) {
      let n = 0;
      while (t.left[n] !== -1) n = x[t.feature[n]] <= t.threshold[n] ? t.left[n] : t.right[n];
      s += t.value[n];
    }
    z = model.bias + model.learning_rate * s;
  }
  return 1 / (1 + Math.exp(-z));
}

/** Where the month is heading: the cost so far, plus the recent pace for the days left. */
export function projectMonth(daily: number[], days: number): number {
  const n = daily.length;
  const k = Math.min(S.recent_days, n);
  return sum(daily) + mean(daily.slice(n - k)) * (days - n);
}

export interface ForecastInput {
  /** The cost of each whole day so far this month, the 1st first */
  daily: number[];
  /** What the customer pays for the month: a flat plan */
  price: number;
  /** Days in the month */
  days: number;
  kind: string;
}

export interface Forecast {
  /** True when the model says this month will cost far more than they pay */
  warn: boolean;
  score: number;
  threshold: number;
  /** Cost so far */
  spent: number;
  /** Where the month is heading at the recent pace, whole dollars */
  projected: number;
  price: number;
  /** projected − price, whole dollars; what they would lose you */
  loss: number;
  /** The last few days' daily cost against the days before (3 = tripled) */
  trend: number;
  day: number;
}

/**
 * The forecast for one customer, or null when there is nothing to forecast:
 * too early in the month, a kind the model never saw, no price, or the loss
 * already here (Meter shows that as a loss, not a forecast).
 */
export function forecast(input: ForecastInput, file: ForecastFile = FORECAST): Forecast | null {
  const { daily, price, days } = input;
  const kind = input.kind as ForecastKind;
  if (!FORECAST_KINDS.includes(kind) || !(price > 0) || daily.length < file.settings.min_day || daily.length >= days) return null;
  const spent = sum(daily);
  if (spent >= file.settings.loss_factor * price) return null;
  const x = forecastFeatures(daily, price, days, kind);
  const score = scoreForecast(file.model, x, daily, price, days);
  const projected = Math.round(projectMonth(daily, days));
  return {
    warn: score >= file.threshold,
    score,
    threshold: file.threshold,
    spent,
    projected,
    price,
    loss: Math.max(0, projected - Math.round(price)),
    trend: Math.exp(x[3]),
    day: daily.length,
  };
}

export interface ForecastWarning extends Forecast {
  /** The day of the month the model first warned */
  since: number;
}

/**
 * What Needs you shows: a customer the model has warned about this month,
 * who is not losing you money yet. A warning holds from the first day the
 * model gives it, as the evaluation counts it: the model learned to warn a
 * week or more ahead, so its score falls as the loss gets close, and the
 * warning must not fall with it. It stands while the month, at the recent
 * pace, still heads past what they pay: a warning whose own projection says
 * no loss has lapsed. Once the customer costs more than they pay, Meter
 * shows the loss itself, not a forecast.
 */
export function forecastWarning(input: ForecastInput, file: ForecastFile = FORECAST): ForecastWarning | null {
  const now = forecast(input, file);
  if (!now || now.spent >= input.price || now.loss <= 0) return null;
  for (let d = file.settings.min_day; d <= input.daily.length; d++) {
    const then = d === input.daily.length ? now : forecast({ ...input, daily: input.daily.slice(0, d) }, file);
    if (then?.warn) return { ...now, since: d };
  }
  return null;
}
