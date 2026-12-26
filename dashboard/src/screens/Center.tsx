import { isTestEvent } from 'meter-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentMarginView, CapView, FeedItemView, ForecastView, ForecastsView, MarginsView, NeedView, NeedsView } from '../api/generated/models';
import { useSource } from '../data/context';
import { andList, money, monthName, thisMonth } from '../lib/format';
import { go, spots } from '../lib/route';
import { didWhat, tierName, workNoun } from '../lib/words';
import { DroidOffDuty } from '../ui/droid';
import { Icon, kindIcon, kindName } from '../ui/icons';
import { Odo } from '../ui/Odo';
import { DialogHead, useOverlay } from '../ui/overlay';
import { TextLink } from '../ui/TextLink';
import type { LeverStateView } from '../api/generated/models';
import type { LeverKey } from '../data/source';
import { askLever, leverWords, workOf } from './Brake';
import { answered, askCap, CAP_HAND_OFF, ForecastCard } from './Forecast';

const POLL_MS = 8000;
// the biggest losses first; the rest wait behind one button
const SHOWN = 5;
const ARRIVAL_MS = 6500;
const cents = (d: number) => Math.round(d * 100);
// the day to forecast as of: today, by this browser's clock
const today = () => new Date().toISOString().slice(0, 10);

export function Center() {
  const source = useSource();
  const overlay = useOverlay();
  const month = thisMonth();
  const [margins, setMargins] = useState<MarginsView | null>(null);
  const [needs, setNeeds] = useState<NeedsView | null>(null);
  const [feed, setFeed] = useState<FeedItemView[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [forecasts, setForecasts] = useState<ForecastsView | null>(null);
  // forecasts seen on screen already: a new one walks in
  const seenForecasts = useRef<Set<string> | null>(null);
  // what a forecast's answer replaced, for its Undo: the cap before, or that there was no watch
  const [answeredHere, setAnsweredHere] = useState<Record<string, { cap?: CapView | null; watch?: true }>>({});

  const load = useCallback(async () => {
    try {
      const [m, n, f, fc] = await Promise.all([source.margins(month), source.needs(month), source.feed(7), source.forecasts(today())]);
      setMargins(m);
      setNeeds(n);
      setFeed(f);
      setForecasts(fc);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [source, month]);

  useEffect(() => {
    load();
    const t = setInterval(() => !document.hidden && load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // the demo: a new customer walks in a few seconds after you arrive
  useEffect(() => {
    const demo = source.demo;
    if (!demo || demo.arrived()) return;
    const t = setTimeout(async () => {
      const first = await demo.arrive();
      if (!first) return;
      await load();
      overlay.toast(`${first.customerName} just made their first call`);
    }, ARRIVAL_MS);
    return () => clearTimeout(t);
    // once per visit to the command center
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  // one click, then fold into a line with Undo; the server holds the state
  const act = async (id: string, run: () => Promise<unknown>, done: string, undo = false) => {
    setBusy(id);
    try {
      await run();
      await load();
      overlay.toast(done);
      if (undo) setBack(id);
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-need="${id}"] button`)?.focus({ preventScroll: true }),
      );
    } catch {
      overlay.toast('That did not go through. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const capForecast = (f: ForecastView) =>
    askCap(overlay, f, () => {
      setAnsweredHere((a) => ({ ...a, [f.customerId]: { cap: f.cap ?? null } }));
      void act(
        f.customerId,
        () => source.setCap(f.customerId, { measure: 'money', limit: f.price, go_cheap_at: 1, hand_off_at: CAP_HAND_OFF }),
        `${f.customerName} is capped at ${money(f.price, false)}`,
        true,
      );
    });
  const watchForecast = (f: ForecastView) => {
    setAnsweredHere((a) => ({ ...a, [f.customerId]: { watch: true } }));
    void act(f.customerId, () => source.setWatch(f.customerId, f.price), `Meter will tell you if ${f.customerName} passes ${money(f.price, false)}`, true);
  };
  const undoForecast = (f: ForecastView) => {
    const before = answeredHere[f.customerId];
    setAnsweredHere((a) => {
      const { [f.customerId]: _, ...rest } = a;
      return rest;
    });
    void act(
      f.customerId,
      () =>
        before?.watch
          ? source.removeWatch(f.customerId)
          : before?.cap
            ? source.setCap(f.customerId, { measure: before.cap.measure, limit: before.cap.limit, go_cheap_at: before.cap.goCheapAt, hand_off_at: before.cap.handOffAt })
            : source.removeCap(f.customerId),
      `${f.customerName} is back in Needs you`,
      true,
    );
  };

  const askPlan = (n: NeedView) => {
    const next = n.suggestedPlan!;
    overlay.open(`Move ${n.customerName} to ${next.name ?? tierName(next.tier)}`, (close) => (
      <>
        <DialogHead title={`Move ${n.customerName} to ${next.name ?? tierName(next.tier)}?`} close={close} />
        <div className="felt">
          <div><Icon name="eye" /><span>{n.customerName} will see this. Their bill changes from their next period.</span></div>
          <div><Icon name="lock" /><span>This month stays at {money(n.charged)} on {tierName(n.plan)}. Nothing already counted moves.</span></div>
          <div><Icon name="trend" /><span>On {next.name ?? tierName(next.tier)}, this month's {workNoun(n.agentKind)} would come to {money(next.charged)}. They cost you {money(n.cost)}.</span></div>
        </div>
        <div className="acts">
          <button className="btn" onClick={close} data-autofocus>Not now</button>
          <button
            className="btn dark"
            id="ok"
            onClick={() => {
              close();
              act(n.customerId, () => source.changePlan(n.customerId, next.id), `${n.customerName} moves to ${next.name ?? tierName(next.tier)} next period`);
            }}
          >
            <Icon name="tag" />Move to {next.name ?? tierName(next.tier)}
          </button>
        </div>
      </>
    ));
  };

  // a lever pull: ask first for what the buyer would feel, one click with Undo for the rest
  const pullLever = (n: NeedView, l: LeverStateView, to: string) => {
    const words = leverWords(l.key as LeverKey, to, n.customerName, n.agentKind);
    const run = () => act(n.customerId, () => source.pullLever(n.customerId, l.key as LeverKey, to), words.done, true);
    if (words.ask) askLever(overlay, words, run);
    else void run();
  };
  const pulled = (n: NeedView) => n.levers.filter((l) => l.pullId);
  const capLine = (n: NeedView) => {
    const w = workOf(n.agentKind);
    const cap = (words: string) => <TextLink to={spots.cap(n.customerId)}>{words}</TextLink>;
    if (n.decision === 'go_cheap') return <> Past {cap('the first point of their cap')}: your app sends new {w.many} to the cheaper model.</>;
    if (n.decision === 'hand_off') return <> At {cap('their cap')}: {w.hand}.</>;
    return '';
  };

  const agents = (margins?.agents ?? []).filter((a) => a.customers > 0);
  const total = agents.reduce((s, a) => s + cents(a.keep), 0);
  const made = agents.reduce((s, a) => s + cents(a.charged), 0);
  const cost = agents.reduce((s, a) => s + cents(a.cost), 0);
  const list = needs?.needs ?? [];
  const settled = (n: NeedView) => (n.kind === 'setup' ? n.levers.some((l) => l.key === 'reread' && l.value === 'weekly') : !!(n.dismissalId || n.nextPlan));
  const open = list.filter((n) => !settled(n));
  const done = list.filter(settled);
  const ahead = (forecasts?.forecasts ?? []).filter((f) => !answered(f));
  const aheadDone = (forecasts?.forecasts ?? []).filter((f) => answered(f));
  const openCount = open.length + ahead.length;
  const freshForecasts = seenForecasts.current ? ahead.filter((f) => !seenForecasts.current!.has(f.customerId)).map((f) => f.customerId) : [];
  useEffect(() => {
    if (forecasts) seenForecasts.current = new Set([...(seenForecasts.current ?? []), ...forecasts.forecasts.map((f) => f.customerId)]);
  }, [forecasts]);
  const demo = source.demo;
  const [demoForecast, setDemoForecast] = useState(() => demo?.forecastArrived() ?? false);
  const forecastArrives = async () => {
    if (!demo) return;
    const ok = await demo.forecastArrives();
    if (!ok) {
      overlay.toast('A forecast needs a few days of the month behind it and a week ahead. Try between the 4th and the 20th.');
      return;
    }
    setDemoForecast(true);
    await load();
    requestAnimationFrame(() => document.querySelector('.need.ahead')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };

  const openRows = (only?: AgentMarginView) =>
    overlay.open('Where it comes from', (close) => (
      <Rows margins={margins!} only={only} close={close} />
    ));

  return (
    <main className="page" id="v-center">
      <div className="hero">
        <section className="meter" aria-label="You keep">
          <div className="meter-head">
            <h2>You keep</h2>
            <span className="when">{monthName(month)} so far</span>
            <Lamp value={margins ? total : null} />
          </div>
          <Odo id="keepOdo" cents={margins ? total : null} label={(m) => `You keep ${m}. See where it comes from.`} onClick={() => margins && openRows()} />
          <div className="meter-foot">
            <button onClick={() => margins && openRows()}><span>You made</span><b id="f-made">{money(made / 100, false)}</b></button>
            <button onClick={() => margins && openRows()}><span>It cost</span><b id="f-cost">{money(cost / 100, false)}</b></button>
            <button className="open-rows" onClick={() => margins && openRows()}><Icon name="rows" /><span>Where it comes from</span></button>
          </div>
        </section>
        <Receipt feed={feed} />
      </div>
      {failed && <p className="note" role="alert"><Icon name="alert" /><span>Can't reach the Meter API. Retrying.</span></p>}
      <div className="work">
        <section>
          <div className="sec-head">
            <h2>Needs you</h2>
            {openCount > 0 && <span className="count" id="count">{openCount}</span>}
          </div>
          {needs && forecasts && !openCount && (
            <div className="clear" id="clear">
              <DroidOffDuty />
              <h3>Nothing needs you</h3>
              <p>{andList(agents.slice(0, 3).map((a) => a.agentName)) || 'Your agents'} {agents.length === 1 ? 'is' : 'are'} on the road. If a customer starts costing you money, they'll show up here first.</p>
            </div>
          )}
          <ul className="needs" id="needs">
            {ahead.map((f, i) => (
              <ForecastCard
                key={'forecast' + f.customerId}
                f={f}
                month={forecasts!.month}
                pulse={i === 0}
                fresh={freshForecasts.includes(f.customerId) || back === f.customerId}
                busy={busy === f.customerId}
                onCap={() => capForecast(f)}
                onWatch={() => watchForecast(f)}
              />
            ))}
            {(all ? open : open.slice(0, SHOWN)).map((n, i) => (
              <li key={n.kind + n.customerId} data-need={n.customerId} data-kind={n.kind} className={`need${i === 0 && !ahead.length ? ' pulse' : ''}${back === n.customerId ? ' back' : ''}`}>
                <div className="body">
                  <span className="face"><Icon name={kindIcon(n.agentKind)} /></span>
                  <h3>{n.customerName}</h3>
                  {n.kind === 'setup' ? (
                    <>
                      <span className="amt setup"><span className="sr">setup work </span>{money(n.setupCost, false)}</span>
                      <p>
                        Re-reading their site every night has cost you {money(n.setupCost)} this month. They don't feel it either way: re-read weekly and it costs about a seventh.
                      </p>
                    </>
                  ) : (
                    <>
                      <span className="amt"><span className="sr">losing </span>{money(-n.loss, false)}</span>
                      <p>
                        {n.agentName} works for them on {tierName(n.plan)}. They pay {money(n.charged)} and their {workNoun(n.agentKind)} have cost you {money(n.cost)} this month.
                        {n.suggestedPlan && ` On ${n.suggestedPlan.name ?? tierName(n.suggestedPlan.tier)} they'd pay ${money(n.suggestedPlan.charged)}.`}
                        {capLine(n)}
                      </p>
                    </>
                  )}
                  {pulled(n).map((l) => (
                    <div className="pulled" key={l.key}>
                      <Icon name={leverWords(l.key as LeverKey, l.value, n.customerName, n.agentKind).icon} />
                      <span>{leverWords(l.key as LeverKey, l.value, n.customerName, n.agentKind).done}</span>
                      <button className="btn" disabled={busy === n.customerId} onClick={() => act(n.customerId, () => source.undoPull(l.pullId!), 'Undone. Your app put it back.')}>
                        <Icon name="undo" />Undo
                      </button>
                    </div>
                  ))}
                  <div className="acts">
                    {n.kind === 'setup' && n.levers.filter((l) => l.key === 'reread' && l.value === 'nightly').map((l) => (
                      <button key={l.key} className="btn dark" data-lever="reread" disabled={busy === n.customerId} onClick={() => pullLever(n, l, 'weekly')}>
                        <Icon name="refresh" />Re-read weekly
                      </button>
                    ))}
                    {n.kind === 'loss' && n.suggestedPlan && (
                      <button className="btn dark" disabled={busy === n.customerId} onClick={() => askPlan(n)}>
                        <Icon name="tag" />Move to {n.suggestedPlan.name ?? tierName(n.suggestedPlan.tier)}
                      </button>
                    )}
                    {n.levers.filter((l) => !l.pullId && l.key !== 'reread').map((l) => {
                      const to = l.key === 'model' ? 'cheap' : 'paused';
                      const words = leverWords(l.key as LeverKey, to, n.customerName, n.agentKind);
                      return (
                        <button key={l.key} className="btn" data-lever={l.key} disabled={busy === n.customerId} onClick={() => pullLever(n, l, to)}>
                          <Icon name={words.icon} />{words.label}
                        </button>
                      );
                    })}
                    <button className="btn quiet" onClick={() => go(`c/${n.customerId}`)}><Icon name="clock" />See their month</button>
                    {n.kind === 'loss' && <button
                      className="btn icon quiet"
                      aria-label="Leave it for now"
                      title="Leave it for now"
                      disabled={busy === n.customerId}
                      onClick={() => act(n.customerId, () => source.leaveForNow(n.customerId, month), `Left ${n.customerName} for now`)}
                    >
                      <Icon name="x" />
                    </button>}
                  </div>
                </div>
              </li>
            ))}
            {!all && open.length > SHOWN && (
              <li className="more-needs">
                <button className="btn quiet" onClick={() => setAll(true)}>
                  <Icon name="down" />{open.length - SHOWN} more losing you less
                </button>
              </li>
            )}
            {aheadDone.map((f) => {
              const line = answered(f)!;
              return (
                <li key={'forecast' + f.customerId} data-need={f.customerId} data-kind="forecast" className="need done">
                  <div className="line">
                    <Icon name={line.icon} />
                    <span>{line.text}</span>
                    {answeredHere[f.customerId] && (
                      <button className="btn" disabled={busy === f.customerId} onClick={() => undoForecast(f)}>
                        <Icon name="undo" />Undo
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
            {done.map((n) => (
              <li key={n.kind + n.customerId} data-need={n.customerId} data-kind={n.kind} className="need done">
                <div className="line">
                  <Icon name={n.kind === 'setup' ? 'refresh' : n.nextPlan ? 'tag' : 'x'} />
                  <span>
                    {n.kind === 'setup' ? leverWords('reread', 'weekly', n.customerName, n.agentKind).done : n.nextPlan
                      ? <>{n.customerName} moves to <TextLink to={spots.plan(n.customerId)}>{n.nextPlan.name ?? tierName(n.nextPlan.tier)}</TextLink> from their next period.</>
                      : `Left ${n.customerName} for now. Back here next month if they still cost you more than they pay.`}
                  </span>
                  <button
                    className="btn"
                    disabled={busy === n.customerId}
                    onClick={() =>
                      act(
                        n.customerId,
                        () =>
                          n.kind === 'setup'
                            ? source.undoPull(n.levers.find((l) => l.key === 'reread')!.pullId!)
                            : n.nextPlan ? source.cancelPlanChange(n.customerId) : source.undoLeave(n.dismissalId!),
                        n.kind === 'setup' ? `${n.customerName}'s site is re-read nightly again` : n.nextPlan ? 'Plan change cancelled' : `${n.customerName} is back in Needs you`,
                        true,
                      )
                    }
                  >
                    <Icon name="undo" />Undo
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {demo && (
            <div className="demo-bar">
              <button className="btn" id="demoForecast" disabled={demoForecast} onClick={() => void forecastArrives()}>
                <Icon name="trend" />Demo: a forecast arrives
              </button>
            </div>
          )}
        </section>
        <section>
          <div className="sec-head"><h2>Your agents</h2></div>
          <ul className="agents" id="agents">
            {agents.map((a) => (
              <li key={a.agentId}>
                <button data-agent={a.agentId} onClick={() => openRows(a)}>
                  <span className="face" role="img" aria-label={kindName(a.kind)} title={kindName(a.kind)}><Icon name={kindIcon(a.kind)} /></span>
                  <span><b className="name">{a.agentName}</b><small className="n">{a.customers} {a.customers === 1 ? 'customer' : 'customers'}</small></span>
                  <span className={`keep${a.keep < 0 ? ' loss' : ''}`}><b>{money(Math.abs(a.keep), false)}</b><small>{a.keep < 0 ? 'you lose' : 'you keep'}</small></span>
                </button>
              </li>
            ))}
          </ul>
          <p className="priced">{monthName(month)} events, each costed at the <TextLink to="prices">provider price</TextLink> in force on its day.</p>
        </section>
      </div>
    </main>
  );
}

/** Green for a moment when the total rises, red when it falls. */
function Lamp({ value }: { value: number | null }) {
  const last = useRef<number | null>(null);
  const [state, setState] = useState('');
  useEffect(() => {
    if (value === null) return;
    if (last.current !== null && value !== last.current) {
      setState(value > last.current ? ' up' : ' down');
      const t = setTimeout(() => setState(''), 700);
      last.current = value;
      return () => clearTimeout(t);
    }
    last.current = value;
  }, [value]);
  return <span className={`lamp${state}`} id="lamp" aria-hidden="true" />;
}

/** The latest events, printed onto a till roll as they come in. */
function Receipt({ feed }: { feed: FeedItemView[] }) {
  const seen = useRef<Set<string> | null>(null);
  const ol = useRef<HTMLOListElement>(null);
  const fresh = seen.current ? feed.filter((e) => !seen.current!.has(e.id)).map((e) => e.id) : [];
  useEffect(() => {
    if (fresh.length && ol.current) {
      ol.current.classList.remove('push');
      void ol.current.offsetWidth;
      ol.current.classList.add('push');
    }
    if (feed.length) seen.current = new Set(feed.map((e) => e.id));
  });
  return (
    <aside className="receipt" aria-label="Just now">
      <div className="roll">
        <div className="paper">
          {feed.length ? (
            <ol id="feed" ref={ol}>
              {feed.map((e) => (
                <li key={e.id} className={fresh.includes(e.id) ? 'new' : ''}>
                  <span className="ic"><Icon name={kindIcon(e.agentKind)} /></span>
                  {/* only the demo's feed carries the event id; the API's does not */}
                  <span>{isTestEvent(e.id) ? `Test event for ${e.customerName}` : <>{e.agentName} {didWhat(e.agentKind, e.outcome)} for {e.customerName}</>}</span>
                  <b className="cost">{money(-e.cost)}</b>
                </li>
              ))}
            </ol>
          ) : (
            <p className="blank">Calls, chats and runs print here as they happen.</p>
          )}
        </div>
      </div>
      <div className="slot" aria-hidden="true" />
    </aside>
  );
}

/** Every number behind the meter, by agent, or one agent's customers. */
function Rows({ margins, only, close }: { margins: MarginsView; only?: AgentMarginView; close: () => void }) {
  const keep = (k: number) => <td className={k < 0 ? 'loss' : ''}>{money(k)}</td>;
  return (
    <>
      <DialogHead title={only ? `${only.agentName}'s customers` : 'Where it comes from'} close={close} />
      <div className="tbl-wrap">
        <table className="rows-tbl">
          <thead><tr><th>{only ? 'Customer' : 'Agent'}</th><th>You made</th><th>Setup</th><th>Running</th><th>You keep</th></tr></thead>
          <tbody>
            {only
              ? margins.customers.filter((c) => c.agentId === only.agentId).sort((a, b) => a.keep - b.keep).map((c) => (
                  <tr key={c.customerId}>
                    <td><button className="link" onClick={() => { close(); go(`c/${c.customerId}`); }}>{c.customerName}</button></td>
                    <td>{money(c.charged, false)}</td><td>{money(c.setupCost, false)}</td><td>{money(c.runningCost, false)}</td>{keep(c.keep)}
                  </tr>
                ))
              : margins.agents.filter((a) => a.customers > 0).map((a) => (
                  <tr key={a.agentId}>
                    <td>{a.agentName}</td><td>{money(a.charged, false)}</td><td>{money(a.setupCost, false)}</td><td>{money(a.runningCost, false)}</td>{keep(a.keep)}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      <p className="stamp">Each event is costed at the <TextLink to="prices">provider price</TextLink> in force on its day. Made, setup and running are rounded to the dollar.</p>
    </>
  );
}
