import { useEffect, useState, type FormEvent } from 'react';
import type { BuyerLinkView, CapStatusView, CapView } from '../api/generated/models';
import { useSource } from '../data/context';
import type { LeverKey } from '../data/source';
import { money, niceDate } from '../lib/format';
import { go, spots } from '../lib/route';
import { Icon, kindIcon, type IconName } from '../ui/icons';
import { copyText, DialogHead, useOverlay } from '../ui/overlay';
import { TextLink } from '../ui/TextLink';

// The brake on the founder's side: a customer's cap, the levers, and the
// buyer's link. Meter never switches a model itself; it answers the
// founder's app, and asks it through the levers it declared.

const WORK: Record<string, { one: string; many: string; hand: string }> = {
  voice: { one: 'call', many: 'calls', hand: 'new calls ring a person' },
  chatbot: { one: 'chat', many: 'chats', hand: 'new chats go to a person' },
  coding: { one: 'run', many: 'runs', hand: 'new runs wait for a person' },
};
export const workOf = (kind: string) => WORK[kind] ?? { one: 'task', many: 'tasks', hand: 'new work goes to a person' };

const amount = (cap: CapView, n: number) => (cap.measure === 'money' ? money(n) : `${n.toLocaleString('en-US')} ${n === 1 ? 'event' : 'events'}`);

/** How a lever reads on a button, in a done line, and in the ask-first dialog. */
export function leverWords(key: LeverKey, to: string, name: string, kind: string) {
  const w = workOf(kind);
  if (key === 'model')
    return to === 'cheap'
      ? { label: 'Use a cheaper model', icon: 'swap' as IconName, done: `${name}'s new ${w.many} use the cheaper model.`, ask: `Put ${name} on a cheaper model?`, felt: [`New ${w.many} use the cheaper model. A ${w.one} already going finishes on the current one.`, `${name} may notice slower or weaker answers. It changes what they get.`] }
      : { label: 'Back to the standard model', icon: 'swap' as IconName, done: `${name} is back on the standard model.` };
  if (key === 'pause')
    return to === 'paused'
      ? { label: `Pause ${name}`, icon: 'pause' as IconName, done: `Paused for ${name}. Nothing new is answered for them.`, ask: `Pause for ${name}?`, felt: [`New ${w.many} are not answered by the agent: ${w.hand}.`, `A ${w.one} running right now finishes.`, `${name} will notice.`] }
      : { label: `Turn ${name} back on`, icon: 'refresh' as IconName, done: `${name} is answered again.` };
  return to === 'weekly'
    ? { label: 'Re-read weekly', icon: 'refresh' as IconName, done: `${name}'s site is re-read weekly now.` }
    : { label: 'Re-read nightly', icon: 'refresh' as IconName, done: `${name}'s site is re-read nightly again.` };
}

/** Asks before a lever the buyer would feel. Resolves true when the founder says go. */
export function askLever(overlay: ReturnType<typeof useOverlay>, words: ReturnType<typeof leverWords>, run: () => Promise<void>) {
  overlay.open(words.ask ?? words.label, (close) => (
    <>
      <DialogHead title={words.ask ?? words.label} close={close} />
      <div className="felt">
        {(words.felt ?? []).map((f, i) => (
          <div key={i}><Icon name={i === 0 ? words.icon : i === 1 ? 'clock' : 'eye'} /><span>{f}</span></div>
        ))}
      </div>
      <div className="acts">
        <button className="btn" onClick={close} data-autofocus>Not now</button>
        <button className="btn dark" id="ok" onClick={() => { close(); void run(); }}><Icon name={words.icon} />{words.label}</button>
      </div>
    </>
  ));
}

/** The cap card on a customer's page: where they stand, and what happens at each point. */
export function CapCard({ customerId, kind, onChange, onDrawn }: { customerId: string; kind: string; onChange?: () => void; onDrawn?: (drawn: boolean) => void }) {
  const source = useSource();
  const overlay = useOverlay();
  const [status, setStatus] = useState<CapStatusView | null>(null);
  const [before, setBefore] = useState<{ cap: CapView | null } | null>(null);
  const w = workOf(kind);

  useEffect(() => {
    source.cap(customerId).then(setStatus, () => undefined);
  }, [source, customerId]);
  useEffect(() => {
    onDrawn?.(!!status);
    return () => onDrawn?.(false);
  }, [status, onDrawn]);
  if (!status) return <section className="card" aria-busy="true"><h2>Cap</h2></section>;

  const apply = async (next: CapView | null, remember: boolean) => {
    const prev = status.cap ?? null;
    const s = next
      ? await source.setCap(customerId, { measure: next.measure, limit: next.limit, go_cheap_at: next.goCheapAt, hand_off_at: next.handOffAt })
      : await source.removeCap(customerId);
    setStatus(s);
    setBefore(remember ? { cap: prev } : null);
    onChange?.();
    if (remember && s.decision !== 'ok') overlay.toast(s.decision === 'go_cheap' ? `${s.customerName} is past the cheaper-model point` : `${s.customerName} is past the hand-off point`);
  };
  const edit = () =>
    overlay.open('Cap', (close) => <CapForm name={status.customerName} kind={kind} cap={status.cap} close={close} save={(c) => apply(c, true)} />);

  const cap = status.cap;
  const reached = (from: number) => status.spent >= from;
  return (
    <section className="card" id="cap">
      <h2>Cap</h2>
      {!cap ? (
        <>
          <p className="lead">No cap. The agent keeps going however much {status.customerName} costs you.</p>
          {before ? (
            <div className="plan-note"><span>Cap removed.</span><button className="btn" onClick={() => apply(before.cap, false)}><Icon name="undo" />Undo</button></div>
          ) : (
            <button className="btn wide-btn" onClick={edit}><Icon name="stop" />Set a cap</button>
          )}
        </>
      ) : (
        <>
          <div className="capbar" role="img" aria-label={`${amount(cap, status.spent)} of ${amount(cap, cap.handOffFrom)} used`}>
            <i style={{ width: `${Math.min(100, (status.spent / cap.handOffFrom) * 100)}%` }} />
          </div>
          <ul className="steps">
            <li>
              <span className={`ic${reached(cap.goCheapFrom) ? ' hit' : ''}`}><Icon name="swap" /></span>
              <span>At {amount(cap, cap.goCheapFrom)}, new {w.many} go to the cheaper model.<small>{reached(cap.goCheapFrom) ? 'Reached this month' : `${amount(cap, Math.max(0, cap.goCheapFrom - status.spent))} to go`}</small></span>
            </li>
            <li>
              <span className={`ic${reached(cap.handOffFrom) ? ' hit' : ''}`}><Icon name="person" /></span>
              <span>At {amount(cap, cap.handOffFrom)}, {w.hand}.<small>{reached(cap.handOffFrom) ? 'Reached this month' : `${amount(cap, Math.max(0, cap.handOffFrom - status.spent))} to go`}</small></span>
            </li>
            <li>
              <span className="ic"><Icon name={kindIcon(kind)} /></span>
              <span>A {w.one} that has already started always finishes. If Meter can't be reached, your agent keeps answering.</span>
            </li>
          </ul>
          {before ? (
            <div className="plan-note"><span>Cap {before.cap ? 'changed' : 'set'}.</span><button className="btn" onClick={() => apply(before.cap, false)}><Icon name="undo" />Undo</button></div>
          ) : (
            <div className="cap-acts">
              <button className="btn wide-btn" onClick={edit}><Icon name="pencil" />Change the cap</button>
              <button className="btn" onClick={() => apply(null, true)}><Icon name="x" />Remove</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function CapForm({ name, kind, cap, close, save }: { name: string; kind: string; cap?: CapView; close: () => void; save: (c: CapView) => Promise<void> }) {
  const [measure, setMeasure] = useState<'money' | 'events'>(cap?.measure ?? 'money');
  const [cheap, setCheap] = useState(cap ? String(cap.goCheapFrom) : '');
  const [hand, setHand] = useState(cap ? String(cap.handOffFrom) : '');
  const [err, setErr] = useState('');
  const w = workOf(kind);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const c = Number(cheap);
    const h = Number(hand);
    if (!(h > 0)) return setErr(`Say where to hand off, in ${measure === 'money' ? 'dollars' : w.many}.`);
    if (!(c > 0) || c > h) return setErr('The cheaper-model point comes first: more than 0, and no more than the hand-off point.');
    if (measure === 'events' && (!Number.isInteger(c) || !Number.isInteger(h))) return setErr(`Whole ${w.many}, please.`);
    // the hand-off point is the limit; the cheap point is its share of it
    const limit = Math.round(h * 100) / 100;
    try {
      await save({ measure, limit, goCheapAt: Math.round((c / limit) * 10_000) / 10_000, handOffAt: 1, goCheapFrom: c, handOffFrom: h });
      close();
    } catch {
      setErr("That didn't save. Try again.");
    }
  };
  const unit = measure === 'money' ? '$' : w.many;
  return (
    <>
      <DialogHead title={`${cap ? 'Change' : 'Set'} ${name}'s cap`} close={close} />
      <form className="form" onSubmit={submit} noValidate>
        <fieldset className="charge">
          <legend>Count</legend>
          <div className="pick two">
            <label><input type="radio" name="measure" checked={measure === 'money'} onChange={() => setMeasure('money')} /><Icon name="tag" />What they cost you</label>
            <label><input type="radio" name="measure" checked={measure === 'events'} onChange={() => setMeasure('events')} /><Icon name={kindIcon(kind)} />Their {w.many}</label>
          </div>
        </fieldset>
        <label className="f">Switch new {w.many} to the cheaper model at
          <span className="field">{measure === 'money' && <span aria-hidden="true">$</span>}<input name="cheap" inputMode="decimal" value={cheap} onChange={(e) => setCheap(e.target.value)} placeholder={measure === 'money' ? '160' : '240'} data-autofocus />{measure === 'events' && <span>{unit}</span>}</span>
        </label>
        <label className="f">Past this, {w.hand}
          <span className="field">{measure === 'money' && <span aria-hidden="true">$</span>}<input name="hand" inputMode="decimal" value={hand} onChange={(e) => setHand(e.target.value)} placeholder={measure === 'money' ? '200' : '300'} />{measure === 'events' && <span>{unit}</span>}</span>
        </label>
        <p className="lead small">Counted this month. A {w.one} that has started always finishes.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="acts"><button type="button" className="btn" onClick={close}>Not now</button><button className="btn dark"><Icon name="check" />Save the cap</button></div>
      </form>
    </>
  );
}

/** The buyer's link: no login, so it can be replaced or revoked. */
export function LinkCard({ customerId, name }: { customerId: string; name: string }) {
  const source = useSource();
  const overlay = useOverlay();
  const [link, setLink] = useState<BuyerLinkView | null>(null);
  useEffect(() => {
    source.buyerLink(customerId).then(setLink, () => undefined);
  }, [source, customerId]);
  if (!link) return null;
  const url = link.token ? `${location.origin}/p/#${link.token}` : null;
  const demo = source.kind === 'browser';
  return (
    <section className="card" id="link">
      <h2>{name}'s link</h2>
      <p className="lead">No login. Anyone with it sees what {name} sees: what the agent did and their bill. Never your cost.</p>
      {demo ? (
        <div className="linkrow"><span>In the demo, the page opens here.</span><button className="btn" onClick={() => go(`see/${customerId}`)}><Icon name="eye" />Open</button></div>
      ) : url ? (
        <div className="linkrow">
          <code>{url}</code>
          <button className="btn" onClick={() => copyText(url).then((ok) => overlay.toast(ok ? 'Link copied. It is shown only now.' : 'Couldn’t copy. Select it and copy it by hand.'))}><Icon name="copy" />Copy</button>
        </div>
      ) : (
        <p className="lead small">{link.live ? `A link made ${niceDate(String(link.createdAt))} is live. Meter keeps only a fingerprint of it, so it can't show it again.` : 'No link yet.'}</p>
      )}
      {!demo && (
        <div className="cap-acts">
          <button className="btn" onClick={async () => setLink(await source.issueBuyerLink(customerId))}><Icon name={link.live ? 'refresh' : 'plus'} />{link.live ? 'Replace it' : 'Make a link'}</button>
          {link.live && <button className="btn" onClick={async () => { setLink(await source.revokeBuyerLink(customerId)); overlay.toast('Link revoked. It stopped working just now.'); }}><Icon name="x" />Revoke</button>}
          <button className="btn" onClick={() => go(`see/${customerId}`)}><Icon name="eye" />See what they see</button>
        </div>
      )}
    </section>
  );
}

/** Menu: what the founder's app declared Meter may change. */
export function openLevers(overlay: ReturnType<typeof useOverlay>, source: ReturnType<typeof useSource>) {
  overlay.open('Levers', (close) => <LeversDialog close={close} source={source} />);
}

function LeversDialog({ close, source }: { close: () => void; source: ReturnType<typeof useSource> }) {
  const [list, setList] = useState<Awaited<ReturnType<typeof source.levers>>['levers'] | null>(null);
  useEffect(() => {
    source.levers().then((l) => setList(l.levers), () => setList([]));
  }, [source]);
  const names: Record<string, [IconName, string]> = {
    model: ['swap', "Switch a customer's model"],
    reread: ['refresh', 'Change how often a site is re-read'],
    pause: ['pause', 'Pause a customer'],
  };
  return (
    <>
      <DialogHead title="What Meter may change" close={close} />
      <p className="lead">Your app declared these. Meter asks your app to do it, signed, and Undo asks it to put it back. Switch one off and its buttons go away.</p>
      {list && !list.length && <p className="note"><Icon name="plug" /><span>Your app hasn't declared any levers. It does that once with <code>PUT /api/v1/admin/levers</code>.</span></p>}
      <ul className="levers">
        {(list ?? []).map((l) => (
          <li key={l.key}>
            <label>
              <span className="ic"><Icon name={names[l.key][0]} /></span>
              <span><b>{names[l.key][1]}</b><small>{l.askFirst ? 'Asks you first' : 'One click, with undo'}</small></span>
              <input type="checkbox" role="switch" checked={l.enabled} onChange={async (e) => setList((await source.toggleLever(l.key, e.target.checked)).levers)} />
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Menu: every capped customer and where they stand. */
export function openCaps(overlay: ReturnType<typeof useOverlay>, source: ReturnType<typeof useSource>) {
  overlay.open('Caps', (close) => <CapsDialog close={close} source={source} />);
}

function CapsDialog({ close, source }: { close: () => void; source: ReturnType<typeof useSource> }) {
  const [caps, setCaps] = useState<CapStatusView[] | null>(null);
  useEffect(() => {
    source.caps().then((c) => setCaps(c.caps), () => setCaps([]));
  }, [source]);
  const said = { ok: 'Under the cap', go_cheap: 'On the cheaper model', hand_off: 'Handed off' };
  return (
    <>
      <DialogHead title="Caps" close={close} />
      <p className="lead">Your app asks Meter before each new piece of work. Near a customer's cap Meter says to go cheaper, and at the cap to hand over to a person. Work already started always finishes.</p>
      {caps && !caps.length && <p className="note"><Icon name="stop" /><span>No caps yet. <TextLink to={spots.find}>Find a customer</TextLink> and set one on their page.</span></p>}
      <ul className="levers caps-list">
        {(caps ?? []).map((c) => (
          <li key={c.customerId}>
            <button onClick={() => { close(); go(`c/${c.customerId}`); }}>
              <span className={`ic${c.decision !== 'ok' ? ' hit' : ''}`}><Icon name={c.decision === 'ok' ? 'check' : c.decision === 'go_cheap' ? 'swap' : 'person'} /></span>
              <span><b>{c.customerName}</b><small>{said[c.decision]}: {c.cap ? `${amount(c.cap, c.spent)} of ${amount(c.cap, c.cap.handOffFrom)}` : ''}</small></span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Menu: the brand on buyer pages. */
export function openBuyerPage(overlay: ReturnType<typeof useOverlay>, source: ReturnType<typeof useSource>) {
  overlay.open('Buyer page', (close) => <BrandDialog close={close} source={source} />);
}

function BrandDialog({ close, source }: { close: () => void; source: ReturnType<typeof useSource> }) {
  const [brand, setBrand] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    source.settings().then((s) => setBrand(s.brandName ?? ''), () => setBrand(''));
  }, [source]);
  const demo = source.kind === 'browser';
  return (
    <>
      <DialogHead title="The page your customers see" close={close} />
      <p className="lead">Each customer gets a link to their month: what the agent did and their bill, under your name. Cost, margin and providers never reach it. To make a link, <TextLink to={spots.find}>find a customer</TextLink> and open their page.</p>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await source.saveSettings({ brand_name: brand ?? '' });
          close();
        } catch {
          setErr(demo ? 'The demo keeps its brand.' : "That didn't save. Try again.");
        }
      }}>
        <label className="f">Your name on the page
          <span className="field"><input value={brand ?? ''} onChange={(e) => setBrand(e.target.value)} maxLength={80} disabled={demo} data-autofocus /></span>
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="acts"><button type="button" className="btn" onClick={close}>Close</button>{!demo && <button className="btn dark"><Icon name="check" />Save</button>}</div>
      </form>
    </>
  );
}
