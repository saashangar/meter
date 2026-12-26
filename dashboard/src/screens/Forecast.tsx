import type { ReactNode } from 'react';
import type { CapView, ForecastView } from '../api/generated/models';
import { money } from '../lib/format';
import { go, spots } from '../lib/route';
import { workNoun } from '../lib/words';
import { Icon } from '../ui/icons';
import { DialogHead, type useOverlay } from '../ui/overlay';
import { TextLink } from '../ui/TextLink';
import { workOf } from './Brake';

// A cap the forecast offers: cheaper at the price, a person past the loss line
export const CAP_HAND_OFF = 1.5;

/** The droid, sitting up: something is coming. */
const Sitter = () => (
  <svg className="sitter" viewBox="0 0 64 64" aria-hidden="true">
    <g fill="none" stroke="#1B1915" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M28 50 42 44 55 53" />
      <path d="M27 54 41 55 57 51" />
    </g>
    <g className="up">
      <rect x="15" y="30" width="21" height="27" rx="10" fill="#FFC524" />
      <rect x="23.7" y="6" width="3" height="7" fill="#1B1915" />
      <rect x="16" y="-1" width="18" height="10" rx="5" fill="#1B1915" />
      <rect x="19" y="1.6" width="12" height="4.8" rx="2.4" fill="#FFC524" />
      <rect x="7" y="18" width="6" height="10" rx="3" fill="#1B1915" />
      <rect x="38" y="18" width="6" height="10" rx="3" fill="#1B1915" />
      <circle cx="25.5" cy="23" r="15" fill="#FFC524" />
      <rect x="13.5" y="15.5" width="24" height="14.5" rx="7.2" fill="#1B1915" />
      <circle cx="20.7" cy="22.7" r="3.3" fill="#FFFDF8" />
      <circle cx="30.3" cy="22.7" r="3.3" fill="#FFFDF8" />
    </g>
  </svg>
);

const dayName = (f: ForecastView, month: string, day: number) =>
  new Date(`${month}-${String(day).padStart(2, '0')}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** So far, where it's heading, and what they pay, on one small chart. */
function Spark({ f, month }: { f: ForecastView; month: string }) {
  const W = 300;
  const H = 96;
  const top = Math.max(f.projected, f.price) * 1.08;
  const x = (d: number) => 4 + (d / f.days) * (W - 8);
  const y = (v: number) => H - 6 - (v / top) * (H - 12);
  let total = 0;
  const pts = [[x(0), y(0)], ...f.daily.map((c, i) => ((total += c), [x(i + 1), y(total)]))];
  const so = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
  const [lx, ly] = pts[pts.length - 1];
  const band = y(f.price);
  return (
    <div className="spark">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${f.customerName} has cost you ${money(f.spent, false)} by ${dayName(f, month, f.day)} and is heading for ${money(f.projected, false)} by the end of the month. They pay ${money(f.price, false)}.`}
      >
        <rect x="0" y={band - 4} width={W} height={H - band + 4} rx="9" fill="#FFE69A" />
        <path d={so} fill="none" stroke="#1B1915" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path d={`M${lx.toFixed(1)} ${ly.toFixed(1)}L${x(f.days).toFixed(1)} ${y(f.projected).toFixed(1)}`} fill="none" stroke="#1B1915" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="1 9" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="keyline">
        <span><i />So far, {money(f.spent, false)}</span>
        <span><i className="dash" />Where it's heading, {money(f.projected, false)}</span>
        <span><i className="band" />What they pay, {money(f.price, false)}</span>
      </div>
    </div>
  );
}

const why = (f: ForecastView) => {
  const work = workNoun(f.agentKind);
  if (f.trend >= 1.5) return `Their ${work} have cost ${f.trend >= 2.95 ? `${Math.round(f.trend)}×` : `${f.trend.toFixed(1)}×`} as much these last 3 days as before.`;
  return `Their ${work} have cost more each week this month.`;
};

/** One forecast in Needs you: marked as a prediction, never in You keep. */
export function ForecastCard({
  f,
  month,
  pulse,
  fresh,
  busy,
  onCap,
  onWatch,
}: {
  f: ForecastView;
  month: string;
  pulse: boolean;
  fresh: boolean;
  busy: boolean;
  onCap: () => void;
  onWatch: () => void;
}) {
  const price = money(f.price, false);
  return (
    <li data-need={f.customerId} data-kind="forecast" className={`need ahead${pulse ? ' pulse' : ''}${fresh ? ' new' : ''}`}>
      <div className="body">
        <span className="face"><Sitter /></span>
        <div>
          <span className="chip guess"><Icon name="trend" />Prediction</span>
          <h3>{f.customerName} will cost you {money(f.projected, false)} by month end</h3>
        </div>
        <p>
          {why(f)} They pay {price}, so at this pace you'd lose {money(f.loss, false)} on them. Nothing has been lost yet.
        </p>
        <Spark f={f} month={month} />
        <div className="acts">
          <button className="btn dark" data-ahead="cap" disabled={busy} onClick={onCap}>
            <Icon name="stop" />Cap at {price}
          </button>
          <button className="btn" data-ahead="watch" disabled={busy} onClick={onWatch}>
            <Icon name="bell" />Tell me if they pass {price}
          </button>
          <button className="btn quiet" onClick={() => go(`c/${f.customerId}`)}><Icon name="clock" />See their month</button>
        </div>
        <p className="fine">
          A forecast from a model trained on synthetic customers, first given on {dayName(f, month, f.since + 1)}. Not counted in You keep.
        </p>
      </div>
    </li>
  );
}

/** The ask-first dialog for a cap: the customer would feel it. */
export function askCap(overlay: ReturnType<typeof useOverlay>, f: ForecastView, run: () => void) {
  const w = workOf(f.agentKind);
  const price = money(f.price, false);
  overlay.open(`Cap ${f.customerName}`, (close) => (
    <>
      <DialogHead title={`Cap ${f.customerName} at ${price}?`} close={close} />
      <div className="felt">
        <div><Icon name="swap" /><span>Once they have cost you {price} this month, {f.agentName} answers their new {w.many} on the cheaper model. Past {money(f.price * CAP_HAND_OFF, false)}, {w.hand}.</span></div>
        <div><Icon name="eye" /><span>{f.customerName} may notice. It changes what they get.</span></div>
        <div><Icon name="chat" /><span>A {w.one} that has already started still finishes.</span></div>
      </div>
      <div className="acts">
        <button className="btn" onClick={close} data-autofocus>Not now</button>
        <button className="btn dark" id="ok" onClick={() => { close(); run(); }}>
          <Icon name="stop" />Cap at {price}
        </button>
      </div>
    </>
  ));
}

/** The line a forecast folds into once you have answered it. */
export function answered(f: ForecastView): { icon: 'stop' | 'bell'; text: ReactNode } | null {
  if (f.cap) return { icon: 'stop', text: capText(f.customerId, f.customerName, f.agentName, f.cap) };
  if (f.watch != null) return { icon: 'bell', text: `Meter will tell you if ${f.customerName} passes ${money(f.watch, false)} this month.` };
  return null;
}

const capText = (id: string, name: string, agent: string, cap: CapView) =>
  cap.measure === 'money' ? (
    <>{name} is <TextLink to={spots.cap(id)}>capped at {money(cap.limit, false)}</TextLink>. Past {money(cap.goCheapFrom, false)}, {agent} uses the cheaper model.</>
  ) : (
    <>{name} has <TextLink to={spots.cap(id)}>a cap of {cap.limit.toLocaleString('en-US')} events</TextLink>.</>
  );
