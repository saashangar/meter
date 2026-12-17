import { estimate, type ChargeHow, type CostRate, type Estimate } from 'meter-core';
import { useMemo, useState, type CSSProperties } from 'react';
import { money, unitPrice } from '../lib/format';
import { go } from '../lib/route';
import { Icon, type IconName } from '../ui/icons';
import { Odo } from '../ui/Odo';

// Works before anything is connected: example provider prices per kind of
// agent, and the founder's own guesses on the sliders.

type Range = [min: number, max: number, step: number, start: number];
interface Kind {
  name: string;
  icon: IconName;
  unit: string;
  one: string;
  usageLabel: string;
  price: [min: number, max: number, start: number];
  go: Range;
  both: [price: number, included: number, rate: number];
  usage: Range;
  costs: CostRate[];
}

const per = (name: string, rate: number): CostRate => ({ name, rate, per: 'unit' });
const flat = (name: string, rate: number): CostRate => ({ name, rate, per: 'month' });

const KINDS: Record<string, Kind> = {
  voice: { name: 'Voice agent', icon: 'phone', unit: 'minutes', one: 'minute', usageLabel: 'Minutes each one talks',
    price: [29, 599, 149], go: [0.05, 1, 0.01, 0.4], both: [49, 500, 0.25], usage: [50, 3000, 10, 700],
    costs: [per('Phone minutes', 0.013), per('Speech to text', 0.0077), per('Model', 0.045), per('Text to speech', 0.05)] },
  chat: { name: 'Chatbot', icon: 'chat', unit: 'chats', one: 'chat', usageLabel: 'Chats each one gets',
    price: [19, 399, 99], go: [0.005, 0.5, 0.005, 0.1], both: [29, 500, 0.06], usage: [100, 8000, 50, 1500],
    costs: [per('Model', 0.021), per('Search their docs', 0.004), flat('Nightly site re-reads', 22), flat('Hosting', 4)] },
  image: { name: 'Image gen', icon: 'image', unit: 'images', one: 'image', usageLabel: 'Images each one makes',
    price: [9, 299, 49], go: [0.01, 0.6, 0.005, 0.15], both: [19, 150, 0.1], usage: [20, 3000, 10, 400],
    costs: [per('Generation', 0.039), per('Upscaling', 0.012), per('Safety check', 0.001), per('Storage', 0.002)] },
  code: { name: 'Coding agent', icon: 'code', unit: 'runs', one: 'run', usageLabel: 'Runs each one starts',
    price: [49, 999, 299], go: [0.5, 12, 0.1, 3.5], both: [99, 30, 3], usage: [5, 500, 1, 90],
    costs: [per('Model', 1.35), per('Sandbox', 0.18), per('Failed tries', 0.31)] },
  support: { name: 'Support bot', icon: 'buoy', unit: 'tickets', one: 'ticket', usageLabel: 'Tickets each one sends',
    price: [29, 799, 199], go: [0.05, 2, 0.01, 0.6], both: [79, 300, 0.45], usage: [50, 4000, 10, 600],
    costs: [per('Model', 0.064), per('Search past tickets', 0.009), per('Handoffs to a person', 0.14), flat('Help centre re-reads', 9)] },
};
const HOWS: [ChargeHow, IconName, string][] = [['month', 'calendar', 'Monthly'], ['go', 'gauge', 'As they go'], ['both', 'both', 'Both']];
const an = (w: string) => `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`;
const whole = (x: number) => Math.floor(x).toLocaleString('en-US');

interface Sliders { price: number; usage: number; included: number; rate: number }

function startFor(k: Kind, how: ChargeHow): Sliders {
  return {
    price: how === 'both' ? k.both[0] : k.price[2],
    usage: k.usage[3],
    included: k.both[1],
    rate: how === 'both' ? k.both[2] : k.go[3],
  };
}

export function Calculator({ signedIn }: { signedIn: boolean }) {
  const [kindKey, setKind] = useState('voice');
  const [how, setHow] = useState<ChargeHow>('month');
  const [customers, setCustomers] = useState(40);
  const [kept, setKept] = useState<Record<string, Sliders>>({});
  const k = KINDS[kindKey];
  const s = kept[kindKey + how] ?? startFor(k, how);
  const set = (patch: Partial<Sliders>) => setKept({ ...kept, [kindKey + how]: { ...s, ...patch } });

  const e = useMemo(
    () => estimate({ customers, how, price: s.price, included: s.included, rate: s.rate, usage: s.usage, costs: k.costs }),
    [customers, how, s.price, s.included, s.rate, s.usage, k.costs],
  );
  const edge = edgeOf(e, k, how, s);

  return (
    <main className="page calc" id="v-calc">
      <div>
        <h1>What are you selling?</h1>
        <p className="lede">See what you'd keep, and where one customer starts costing you money. Nothing to install yet.</p>
        <div className="kinds" role="radiogroup" aria-label="What are you selling?">
          {Object.entries(KINDS).map(([key, v]) => (
            <button key={key} className="kind" role="radio" aria-checked={key === kindKey} onClick={() => setKind(key)}>
              <Icon name={v.icon} /><span>{v.name}</span>
            </button>
          ))}
        </div>
        <div className="pick hows" role="radiogroup" aria-label="How do they pay you?">
          {HOWS.map(([h, icon, label]) => (
            <label key={h}>
              <input type="radio" name="calchow" value={h} checked={how === h} onChange={() => setHow(h)} />
              <Icon name={icon} /><span>{label}</span>
            </label>
          ))}
        </div>
        <div className="sliders">
          <Slider label="Customers" shown={String(customers)} min={1} max={300} step={1} value={customers} onChange={setCustomers} />
          {how !== 'go' && (
            <Slider label="Each pays you, a month" shown={'$' + s.price} min={how === 'both' ? 0 : k.price[0]} max={k.price[1]} step={1}
              value={s.price} onChange={(price) => set({ price })} />
          )}
          {how === 'both' && (
            <Slider label={`${k.unit[0].toUpperCase()}${k.unit.slice(1)} included`} shown={s.included.toLocaleString('en-US')}
              min={0} max={k.usage[1]} step={k.usage[2]} value={s.included} onChange={(included) => set({ included })} />
          )}
          {how !== 'month' && (
            <Slider label={`${how === 'both' ? 'After that, they pay' : 'They pay you,'} ${an(k.one)}`} shown={unitPrice(s.rate)}
              min={k.go[0]} max={k.go[1]} step={k.go[2]} value={s.rate} onChange={(rate) => set({ rate })} />
          )}
          <Slider label={k.usageLabel} shown={s.usage.toLocaleString('en-US')} min={k.usage[0]} max={k.usage[1]} step={k.usage[2]}
            value={s.usage} onChange={(usage) => set({ usage })} risk={{ e, how, k }} />
        </div>
      </div>
      <div className="result">
        <div className="meter">
          <div className="meter-head"><h2>You keep</h2><span className="when">every month</span></div>
          <Odo id="calcOdo" cents={Math.round(e.keep) * 100} showCents={false} label={(m) => `You keep ${m} every month`} />
        </div>
        <div className={`edge${edge.fine ? ' fine' : ''}`} id="edge" aria-live="polite">
          <span className="ic"><Icon name={edge.fine ? 'check' : 'alert'} /></span>
          <p>{edge.text}</p>
        </div>
        <div className="sums">
          <div className="row h"><span>You make</span><b id="c-make">{money(Math.round(e.make), false)}</b></div>
          <div className="row h"><span>It costs</span><b id="c-cost">{money(Math.round(e.cost), false)}</b></div>
          <ul className="lines" id="c-lines">
            {e.lines.map((l) => (
              <li key={l.name}>
                <span>{l.name}</span>
                <small>{l.per === 'month' ? `$${l.rate} a customer` : `${unitPrice(l.rate)} ${an(k.one)}`}</small>
                <b>{money(Math.round(l.total), false)}</b>
              </li>
            ))}
          </ul>
          <p className="stamp">Example provider prices. Swap in your own once you're connected.</p>
        </div>
        <button className="btn dark big go" onClick={() => go(signedIn ? 'center' : 'signin')}>See it running</button>
      </div>
    </main>
  );
}

function Slider({ label, shown, min, max, step, value, onChange, risk }: {
  label: string; shown: string; min: number; max: number; step: number; value: number;
  onChange: (v: number) => void; risk?: { e: Estimate; how: ChargeHow; k: Kind };
}) {
  const pct = ((value - min) / (max - min)) * 100;
  const style: CSSProperties & Record<string, string> = { '--p': `${pct}%` };
  let className: string | undefined;
  if (risk) {
    className = 'risk';
    const at = (x: number) => Math.min(100, Math.max(0, ((x - min) / (max - min)) * 100));
    const loss = risk.e.loss;
    if (risk.how === 'month') {
      style['--b'] = `${at(loss[0].from)}%`;
      if (value > loss[0].from) className += ' over';
    } else {
      // paint the stretches where one customer loses money, filled up to the value
      const ls = loss.map((w) => [at(w.from), at(w.to)]);
      const cuts = [...new Set([0, pct, 100, ...ls.flat()])].sort((a, b) => a - b);
      const stops = cuts.slice(1).map((b, i) => {
        const a = cuts[i];
        const mid = (a + b) / 2;
        const red = ls.some((w) => mid > w[0] && mid < w[1]);
        return `var(--${red ? (mid < pct ? 'loss' : 'loss-bg') : mid < pct ? 'ink' : 'well'}) ${a}% ${b}%`;
      });
      style.background = `linear-gradient(90deg,${stops.join(',')})`;
    }
  }
  return (
    <label className="sl">
      <span className="top-row"><span>{label}</span><output>{shown}</output></span>
      <input type="range" min={min} max={max} step={step} value={value} className={className} style={style}
        onChange={(ev) => onChange(Number(ev.target.value))} />
    </label>
  );
}

function edgeOf(e: Estimate, k: Kind, how: ChargeHow, s: Sliders): { text: React.ReactNode; fine: boolean } {
  const { perUnit, fixed, loss } = e;
  const u = s.usage;
  if (how === 'month') {
    const be = loss[0].from;
    if (be <= 0) return { fine: false, text: <>At ${s.price}, a customer <b>loses you money before their first {k.one}</b>.</> };
    if (u > be) return { fine: false, text: <>One customer starts losing you money at <b>{whole(be)} {k.unit} a month</b>. Yours are already past it.</> };
    return { fine: false, text: <>One customer starts losing you money at <b>{whole(be)} {k.unit} a month</b>. That's {(Math.floor(be) - u).toLocaleString('en-US')} more than they use now.</> };
  }
  if (how === 'go') {
    const gap = s.rate - perUnit;
    if (gap <= 0) return { fine: false, text: <>At {unitPrice(s.rate)} {an(k.one)}, <b>you lose {unitPrice(Math.max(0.01, -gap))} on every {k.one}</b>. The more they use, the more you lose.</> };
    if (fixed > 0) {
      const be = Math.ceil(fixed / gap);
      return u < fixed / gap
        ? { fine: false, text: <>A quiet customer <b>loses you money under {whole(be)} {k.unit} a month</b>: they don't cover their ${fixed} of fixed costs.</> }
        : { fine: true, text: <>Past <b>{whole(be)} {k.unit} a month</b> a customer pays for their fixed costs, and every {k.one} after that is yours.</> };
    }
    return { fine: true, text: <>You keep <b>{unitPrice(gap)} on every {k.one}</b>. The more they use, the more you make.</> };
  }
  if (!loss.length) return { fine: true, text: <>A customer <b>never loses you money</b>. The monthly part covers what's included, and every {k.one} after that pays for itself.</> };
  const w = loss[0];
  if (w.to === Infinity && w.from >= s.included) {
    return { fine: false, text: <>One customer starts losing you money at <b>{whole(w.from)} {k.unit} a month</b>. Each extra {k.one} costs you more than they pay for it.</> };
  }
  if (w.to === Infinity) return { fine: false, text: <>One customer starts losing you money at <b>{whole(w.from)} {k.unit} a month</b>, and it doesn't come back.</> };
  return { fine: false, text: <>A customer <b>loses you money between {whole(w.from)} and {whole(Math.ceil(w.to))} {k.unit} a month</b>: they've used up what ${s.price} covers, and the extra {k.unit} haven't caught up.</> };
}
