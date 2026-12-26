import { isTestEvent } from 'meter-core';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { CapChangeView, LeverPullView, PriceView, TimelineEventView, TimelineView } from '../api/generated/models';
import type { LeverKey } from '../data/source';
import { useSource } from '../data/context';
import { clock, count, dayTitle, duration, itemName, money, monthName, niceDate, shiftMonth, thisMonth, unitPrice } from '../lib/format';
import { useArrival } from '../lib/arrival';
import { newKeys } from '../lib/newKeys';
import { go, spots } from '../lib/route';
import { eventTitle, tierName } from '../lib/words';
import { Icon, kindIcon, type IconName } from '../ui/icons';
import { copyText, useOverlay } from '../ui/overlay';
import { TextLink } from '../ui/TextLink';
import { CapCard, LinkCard, leverWords, workOf } from './Brake';
import { Connect } from './Connect';

/** One customer's month: what they pay, cost and leave you, and every event. */
export function Customer({ id, spot, seq }: { id: string; spot?: string; seq: number }) {
  const source = useSource();
  const overlay = useOverlay();
  const [month, setMonth] = useState(thisMonth());
  const [view, setView] = useState<TimelineView | null>(null);
  const [prices, setPrices] = useState<PriceView[]>([]);
  const [missing, setMissing] = useState(false);
  const [round, setRound] = useState(0);
  const [capDrawn, setCapDrawn] = useState(false);
  const reload = useCallback(() => setRound((r) => r + 1), []);

  // the cap and the plan are shown for this month only
  useEffect(() => {
    if (spot) setMonth(thisMonth());
  }, [spot, seq]);
  useArrival(spot, seq, spot === 'cap' ? capDrawn && month === thisMonth() : !!view);

  useEffect(() => {
    let live = true;
    source.timeline(id, month).then(
      (v) => live && setView(v),
      () => live && setMissing(true),
    );
    return () => {
      live = false;
    };
  }, [source, id, month, round]);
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
  const days = groupByDay([
    ...view.events.map((e) => ({ at: e.timestamp, e })),
    ...view.changes.map((c) => ({ at: String(c.at), c })),
    ...view.pulls.filter((p) => p.status !== 'failed').map((p) => ({ at: String(p.createdAt), p })),
  ].sort((a, b) => b.at.localeCompare(a.at)));
  const current = month === thisMonth();

  return (
    <main className="page narrow" id="v-cust">
      {backBtn}
      <div className="cust-head">
        <div>
          <h1>{view.customerName}</h1>
          <div className="via"><i><Icon name={kindIcon(view.agentKind)} /></i>{view.agentName} works for them</div>
        </div>
        <button className="btn taxi" onClick={() => go(`see/${id}`)}><Icon name="eye" />See what {firstName(view.customerName)} sees</button>
        <div className="seg" role="tablist" aria-label="Month">
          {[shiftMonth(thisMonth(), -1), thisMonth()].map((m) => (
            <button key={m} role="tab" aria-selected={m === month} onClick={() => setMonth(m)}>{monthName(m)}</button>
          ))}
        </div>
      </div>
      {newKeys.has(id) && (
        <section className="card" id="key">
          <h2>Their key</h2>
          <p className="lead">Put this key on their events. {view.agentName} starts counting them when the first one arrives. It is shown only now.</p>
          <div className="linkrow">
            <code>{newKeys.get(id)}</code>
            <button className="btn" onClick={() => copyText(newKeys.get(id)!).then((ok) => overlay.toast(ok ? 'Key copied' : 'Couldn’t copy. Select it and copy it by hand.'))}><Icon name="copy" />Copy</button>
          </div>
          <Connect id={id} apiKey={newKeys.get(id)!} kind={view.agentKind} onLanded={reload} />
        </section>
      )}
      <div className="cust-sum">
        <div><span>Pays</span><b>{money(view.charged)}</b></div>
        <div><span>Cost you</span><b>{money(view.cost)}</b></div>
        {view.losing
          ? <div className="loss"><span>You lose</span><b>{money(view.loss)}</b></div>
          : <div><span>You keep</span><b>{money(view.keep)}</b></div>}
        <small>{monthName(month)}{current ? ' so far' : ''}, each event at the <TextLink to="prices">price in force</TextLink> on its day</small>
      </div>
      <div className="howpay" id="plan">
        <span className="ic"><Icon name="tag" /></span>
        <span>
          <b>On {view.currentPlan.name ?? tierName(view.currentPlan.tier)}</b>
          <small>{view.nextPlan ? `Moves to ${view.nextPlan.name ?? tierName(view.nextPlan.tier)} from their next period` : 'No plan change waiting'}</small>
        </span>
      </div>
      {current && (
        <div className="care">
          <CapCard customerId={id} kind={view.agentKind} onChange={() => setRound((r) => r + 1)} onDrawn={setCapDrawn} />
          <LinkCard customerId={id} name={view.customerName} />
        </div>
      )}
      {days.length === 0 && <p className="note"><Icon name="clock" /><span>Nothing in {monthName(month)} yet.</span></p>}
      {days.map(([day, events]) => (
        <section key={day}>
          <h2 className="night">{day}</h2>
          <ol className="tl">
            {events.map((m) =>
              'e' in m ? <Row key={m.e.id} e={m.e} kind={view.agentKind} unitOf={unitOf} />
                : 'c' in m ? <Moment key={m.c.id} at={m.at} {...changeWords(m.c, view.agentKind, view.customerName, id)} />
                  : <Moment key={m.p.id + m.p.status} at={m.at} {...pullWords(m.p, view.agentKind, view.customerName)} />,
            )}
          </ol>
        </section>
      ))}
      <p className="numbers-only"><Icon name="lock" />Times, costs and outcomes only. What was said is never stored.</p>
    </main>
  );
}

const unitWord = (unit: string | undefined, n: number) => (unit ? ` ${unit}${n === 1 || unit.endsWith('s') ? '' : 's'}` : '');

type Item = { at: string } & ({ e: TimelineEventView } | { c: CapChangeView } | { p: LeverPullView });

function groupByDay(events: Item[]): [string, Item[]][] {
  const out: [string, Item[]][] = [];
  for (const e of events) {
    const day = dayTitle(e.at);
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
            <b>{isTestEvent(e.eventId) ? 'Test event' : eventTitle(kind, e.outcome, setup)}</b>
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
          {isTestEvent(e.eventId) ? <p>A test from this page. It costs nothing and isn’t billed.</p> : <>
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
          <p>{priced ? <><TextLink to={spots.price(e.costLines.find((l) => l.priceEffectiveFrom === priced)!.item)}>Provider prices</TextLink> as of {niceDate(priced)}.</> : 'Costs as your app sent them.'}</p>
          </>}
        </div>
      </div>
    </li>
  );
}

const firstName = (name: string) => name.split(/[’']/)[0];

function changeWords(c: CapChangeView, kind: string, name: string, id: string): { icon: IconName; title: string; sub: ReactNode } {
  const w = workOf(kind);
  if (c.to === 'go_cheap') return { icon: 'swap', title: 'Switched to the cheaper model', sub: <>{name} passed <TextLink to={spots.cap(id)}>the cap's first point</TextLink>. New {w.many} only.</> };
  if (c.to === 'hand_off') return { icon: 'person', title: 'Handed off', sub: <>{name} reached <TextLink to={spots.cap(id)}>the cap</TextLink>: {w.hand}.</> };
  return { icon: 'check', title: 'Back under the cap', sub: `New ${w.many} run as usual.` };
}

function pullWords(p: LeverPullView, kind: string, name: string): { icon: IconName; title: string; sub: string } {
  const words = leverWords(p.lever as LeverKey, p.to, name, kind);
  return p.status === 'undone'
    ? { icon: 'undo', title: `Undone: ${words.label.toLowerCase()}`, sub: 'Your app put it back.' }
    : { icon: words.icon, title: words.label, sub: `Your app took it. ${words.done}` };
}

function Moment({ at, icon, title, sub }: { at: string; icon: IconName; title: string; sub: ReactNode }) {
  return (
    <li>
      <time dateTime={at}>{clock(at)}</time>
      <div className="switch-ev"><span className="ic"><Icon name={icon} /></span><div><b>{title}</b><small>{sub}</small></div></div>
    </li>
  );
}
