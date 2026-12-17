import { useEffect, useState } from 'react';
import type { PriceView, TimelineEventView, TimelineView } from '../api/generated/models';
import { useSource } from '../data/context';
import { clock, count, dayTitle, duration, itemName, money, monthName, niceDate, shiftMonth, thisMonth, unitPrice } from '../lib/format';
import { go } from '../lib/route';
import { eventTitle, tierName } from '../lib/words';
import { Icon, kindIcon, type IconName } from '../ui/icons';
import { copyText, useOverlay } from '../ui/overlay';

/** One customer's month: what they pay, cost and leave you, and every event. */
export function Customer({ id }: { id: string }) {
  const source = useSource();
  const [month, setMonth] = useState(thisMonth());
  const [view, setView] = useState<TimelineView | null>(null);
  const [prices, setPrices] = useState<PriceView[]>([]);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let live = true;
    setView(null);
    source.timeline(id, month).then(
      (v) => live && setView(v),
      () => live && setMissing(true),
    );
    return () => {
      live = false;
    };
  }, [source, id, month]);
  useEffect(() => {
    source.prices().then(setPrices, () => undefined);
  }, [source]);

  const backBtn = (
    <button className="btn back-btn" onClick={() => go('center')}><Icon name="back" />Back</button>
  );
  if (missing) {
    return (
      <main className="page narrow" id="v-cust">
        {backBtn}
        <div className="page-head"><div><h1>No such customer</h1><p className="sub">They may have been removed.</p></div></div>
      </main>
    );
  }
  if (!view) return <main className="page narrow" id="v-cust" aria-busy="true">{backBtn}</main>;

  const unitOf = (item: string) => prices.find((p) => p.item === item)?.unit;
  const days = groupByDay(view.events);
  const current = month === thisMonth();

  return (
    <main className="page narrow" id="v-cust">
      {backBtn}
      <div className="cust-head">
        <div>
          <h1>{view.customerName}</h1>
          <div className="via"><i><Icon name={kindIcon(view.agentKind)} /></i>{view.agentName} works for them</div>
        </div>
        <div className="seg" role="tablist" aria-label="Month">
          {[shiftMonth(thisMonth(), -1), thisMonth()].map((m) => (
            <button key={m} role="tab" aria-selected={m === month} onClick={() => setMonth(m)}>{monthName(m)}</button>
          ))}
        </div>
      </div>
      <div className="cust-sum">
        <div><span>Pays</span><b>{money(view.charged)}</b></div>
        <div><span>Cost you</span><b>{money(view.cost)}</b></div>
        {view.losing
          ? <div className="loss"><span>You lose</span><b>{money(view.loss)}</b></div>
          : <div><span>You keep</span><b>{money(view.keep)}</b></div>}
        <small>{monthName(month)}{current ? ' so far' : ''}, each event at the price in force on its day</small>
      </div>
      <div className="howpay">
        <span className="ic"><Icon name="tag" /></span>
        <span>
          <b>On {view.currentPlan.name ?? tierName(view.currentPlan.tier)}</b>
          <small>{view.nextPlan ? `Moves to ${view.nextPlan.name ?? tierName(view.nextPlan.tier)} from their next period` : 'No plan change waiting'}</small>
        </span>
      </div>
      {days.length === 0 && <p className="note"><Icon name="clock" /><span>Nothing in {monthName(month)} yet.</span></p>}
      {days.map(([day, events]) => (
        <section key={day}>
          <h2 className="night">{day}</h2>
          <ol className="tl">
            {events.map((e) => <Row key={e.id} e={e} kind={view.agentKind} unitOf={unitOf} />)}
          </ol>
        </section>
      ))}
      <p className="numbers-only"><Icon name="lock" />Times, costs and outcomes only. What was said is never stored.</p>
    </main>
  );
}

const unitWord = (unit: string | undefined, n: number) => (unit ? ` ${unit}${n === 1 || unit.endsWith('s') ? '' : 's'}` : '');

function groupByDay(events: TimelineEventView[]): [string, TimelineEventView[]][] {
  const out: [string, TimelineEventView[]][] = [];
  for (const e of events) {
    const day = dayTitle(e.timestamp);
    const last = out[out.length - 1];
    if (last && last[0] === day) last[1].push(e);
    else out.push([day, [e]]);
  }
  return out;
}

function Row({ e, kind, unitOf }: { e: TimelineEventView; kind: string; unitOf: (item: string) => string | undefined }) {
  const overlay = useOverlay();
  const [open, setOpen] = useState(false);
  const setup = e.costLines.length > 0 && e.costLines.every((l) => l.kind === 'setup');
  const ic: [string, IconName, string] =
    e.outcome === 'failed' ? ['bad', 'alert', 'Failed']
      : e.outcome === 'booked' ? ['ok', 'calendar', 'Booked']
        : e.outcome === 'resolved' ? ['ok', 'check', 'Resolved']
          : ['', setup ? 'refresh' : kindIcon(kind), 'Done'];
  const priced = e.costLines.map((l) => l.priceEffectiveFrom).filter((d): d is string => !!d).sort().pop();
  const more = `more-${e.id}`;
  return (
    <li>
      <time dateTime={e.timestamp}>{clock(e.timestamp)}</time>
      <div className="call">
        <button className="call-row" aria-expanded={open} aria-controls={more} onClick={() => setOpen(!open)}>
          <span className={`ic ${ic[0]}`} role="img" aria-label={ic[2]}><Icon name={ic[1]} /></span>
          <span className="what">
            <b>{eventTitle(kind, e.outcome, setup)}</b>
          </span>
          <span className="dur">{e.durationMs !== null && <><Icon name="clock" /><span className="sr">Duration </span>{duration(e.durationMs)}</>}</span>
          <span className="cost"><span className="sr">Cost </span>{money(e.cost.total)}</span>
          <Icon name="down" className="chev" />
        </button>
        {e.traceId && (
          <div className="trace">
            <span>Trace</span><code>{e.traceId}</code>
            <button className="btn" onClick={() => copyText(e.traceId!).then((ok) => overlay.toast(ok ? 'Trace id copied' : 'Couldn’t copy. Select the id and copy it by hand.'))}>
              <Icon name="copy" />Copy
            </button>
          </div>
        )}
        <div className="more" id={more} hidden={!open}>
          <ul>
            {e.costLines.map((l, i) => (
              <li key={i}>
                <span>{itemName(l.item)}{l.kind === 'setup' ? ', setup' : ''}</span>
                <small>
                  {l.units !== null && l.unitPrice !== null
                    ? `${count(l.units)}${unitWord(unitOf(l.item), l.units)} at ${unitPrice(l.unitPrice)}`
                    : 'Amount sent by your app'}
                </small>
                <b>{money(l.amount)}</b>
              </li>
            ))}
          </ul>
          <p>{priced ? `Provider prices as of ${niceDate(priced)}.` : 'Costs as your app sent them.'}</p>
        </div>
      </div>
    </li>
  );
}
