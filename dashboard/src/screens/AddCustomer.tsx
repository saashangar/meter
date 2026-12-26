import { estimate, ratesFromMix, type ChargeHow, type CostRate, type Pay } from 'meter-core';
import { useEffect, useState, type FormEvent } from 'react';
import type { AgentMarginView } from '../api/generated/models';
import { useSource } from '../data/context';
import { money, thisMonth } from '../lib/format';
import { KINDS } from '../lib/kinds';
import { newKeys } from '../lib/newKeys';
import { go } from '../lib/route';
import { Icon, kindIcon, type IconName } from '../ui/icons';
import { DialogHead, useOverlay } from '../ui/overlay';

const HOWS: [ChargeHow, IconName, string][] = [['month', 'calendar', 'Monthly'], ['go', 'gauge', 'As they go'], ['both', 'both', 'Both']];
// an agent's kind, as the calculator knows it, and what one of their customers does
const CALC: Record<string, [key: string, verb: string]> = {
  voice: ['voice', 'talks'], chatbot: ['chat', 'gets'], image: ['image', 'makes'], coding: ['code', 'starts'], support: ['support', 'sends'],
};
// a cap hands off at the cap, and goes cheaper on the way there
const CHEAP_FROM = 0.8;

interface Draft { how: ChargeHow; monthly: string; rate: string; included: string }

/** NaN unless it reads as an amount with no more than `decimals` after the point. */
const amount = (text: string, decimals: number) => {
  const plain = text.replace(/[$,\s]/g, '');
  const fraction = plain.split('.')[1]?.length ?? 0;
  return /^(\d+|\d*\.\d+)$/.test(plain) && fraction <= decimals ? Number(plain) : NaN;
};

function readPay(d: Draft, one: string): { pay: Pay } | { error: string; field: string } {
  const monthly = amount(d.monthly, 2);
  const rate = amount(d.rate, 4);
  const included = amount(d.included, 0);
  if (d.how === 'month') return monthly > 0 ? { pay: { how: 'month', monthly } } : { error: 'Type what they pay you a month.', field: 'monthly' };
  if (d.how === 'go') return rate > 0 ? { pay: { how: 'go', rate } } : { error: `Type what they pay you for one ${one}.`, field: 'rate' };
  if (!(monthly > 0)) return { error: 'Type the part they pay every month.', field: 'monthly' };
  if (!(included >= 0)) return { error: `Type how many ${one}s are included. 0 is fine.`, field: 'included' };
  if (!(rate > 0)) return { error: `Type what they pay for each ${one} after that.`, field: 'rate' };
  return { pay: { how: 'both', monthly, included, rate } };
}

export function openAddCustomer(overlay: ReturnType<typeof useOverlay>, source: ReturnType<typeof useSource>) {
  overlay.open('Add a customer', (close) => <AddCustomer close={close} source={source} toast={overlay.toast} />);
}

function AddCustomer({ close, source, toast }: { close: () => void; source: ReturnType<typeof useSource>; toast: (text: string) => void }) {
  const [agents, setAgents] = useState<AgentMarginView[] | null>(null);
  const [agentId, setAgentId] = useState('');
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<Draft>({ how: 'month', monthly: '', rate: '', included: '' });
  const [cap, setCap] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    source.margins(thisMonth()).then((m) => {
      setAgents(m.agents);
      setAgentId((id) => id || (m.agents[0]?.agentId ?? ''));
    }, () => setError("Can't reach the Meter API."));
  }, [source]);

  // the demo has example costs only; a real Meter has what this agent consumed, at today's prices
  const example = source.kind === 'browser';
  const [real, setReal] = useState<{ agentId: string; costs: CostRate[] | null } | null>(null);
  useEffect(() => {
    if (example || !agentId) return;
    let live = true;
    Promise.all([source.costMix(agentId), source.prices()]).then(
      ([mix, prices]) => live && setReal({ agentId, costs: mix && ratesFromMix(mix, prices, new Date()) }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [source, agentId, example]);

  const kind = agents?.find((a) => a.agentId === agentId)?.kind;
  const calc = kind ? CALC[kind] : undefined;
  const k = calc && KINDS[calc[0]];
  const one = k?.one ?? 'unit';
  const costs = example ? k?.costs : real?.agentId === agentId ? real.costs : null;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fail = (message: string, field: string) => {
      setError(message);
      form.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
    };
    if (!name.trim()) return fail('Give them a name, so you can find them later.', 'name');
    const read = readPay(draft, one);
    if ('error' in read) return fail(read.error, read.field);
    const limit = cap.trim() ? amount(cap, 2) : null;
    if (limit !== null && !(limit > 0)) return fail('The cap needs to be a dollar amount. Leave it empty for no cap.', 'cap');
    if (!agentId) return fail('Pick who works for them.', 'agent');
    setError('');
    setBusy(true);
    let made;
    try {
      made = await source.createCustomer({ name: name.trim(), agentId, pay: read.pay });
    } catch {
      setBusy(false);
      return setError("That didn't save. Try again.");
    }
    newKeys.set(made.id, made.apiKey);
    if (limit !== null) {
      // they exist now: a cap that fails must not lead to adding them twice
      await source.setCap(made.id, { measure: 'money', limit, go_cheap_at: CHEAP_FROM, hand_off_at: 1 })
        .catch(() => toast("Added, but the cap didn't save. Set it on their page."));
    }
    close();
    go(`c/${made.id}`);
  };

  const box = (field: 'monthly' | 'rate' | 'included', label: string, placeholder: string, before?: string, after?: string) => (
    <span className="field">
      {before && <span aria-hidden="true">{before}</span>}
      <input name={field} inputMode="decimal" aria-label={label} placeholder={placeholder} value={draft[field]} onChange={(e) => set({ [field]: e.target.value })} />
      {after && <span className="suf">{after}</span>}
    </span>
  );

  return (
    <>
      <DialogHead title="Add a customer" close={close} />
      <form className="form" id="addForm" onSubmit={submit} noValidate>
        <label className="f">Name
          <span className="field"><input name="name" placeholder="Harbor Dental" autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} data-autofocus /></span>
        </label>
        <fieldset>
          <legend>Who works for them?</legend>
          <div className="pick">
            {(agents ?? []).map((a) => (
              <label key={a.agentId}>
                <input type="radio" name="agent" value={a.agentId} checked={a.agentId === agentId} onChange={() => setAgentId(a.agentId)} />
                <Icon name={kindIcon(a.kind)} /><span>{a.agentName}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="charge">
          <legend>What do they pay you?</legend>
          <div className="pick hows">
            {HOWS.map(([how, icon, label]) => (
              <label key={how}>
                <input type="radio" name="how" checked={draft.how === how} onChange={() => set({ how })} />
                <Icon name={icon} /><span>{label}</span>
              </label>
            ))}
          </div>
          {draft.how === 'month' && <div className="cl">{box('monthly', 'They pay a month, in dollars', '199', '$', 'a month')}</div>}
          {draft.how === 'go' && <div className="cl">{box('rate', `They pay for one ${one}, in dollars`, '0.40', '$', `a ${one}`)}</div>}
          {draft.how === 'both' && (
            <>
              <div className="cl">{box('monthly', 'They pay a month, in dollars', '49', '$', 'a month')}</div>
              <div className="cl">{box('included', `${one}s included`, '500', undefined, `${one}s`)}<span className="then">included</span></div>
              <div className="cl"><span className="then">then</span>{box('rate', `They pay for each ${one} after that, in dollars`, '0.25', '$', `a ${one}`)}</div>
            </>
          )}
          {calc && costs && <Say draft={draft} kind={calc} costs={costs} example={example} />}
        </fieldset>
        <label className="f"><span>Cap, a month <small>optional</small></span>
          <span className="field"><span aria-hidden="true">$</span><input name="cap" inputMode="decimal" placeholder="No cap" value={cap} onChange={(e) => setCap(e.target.value)} /></span>
          <small>The most they may cost you. At 80% Meter tells your app to use a cheaper model, and at 100% to hand over to a person.</small>
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <div className="acts">
          <button type="button" className="btn" onClick={close}>Not now</button>
          <button className="btn dark" disabled={busy || !agents}><Icon name="plus" />Add customer</button>
        </div>
      </form>
    </>
  );
}

/** What one such customer would pay, cost and leave, by the calculator's math. */
function Say({ draft, kind: [key, verb], costs: rates, example }: { draft: Draft; kind: [string, string]; costs: CostRate[]; example: boolean }) {
  const k = KINDS[key];
  const read = readPay(draft, k.one);
  if ('error' in read) return <p className="say" aria-live="polite">Fill these in and you'll see what you keep.</p>;
  const { pay } = read;
  let usage = k.usage[3];
  // show what happens past the included part, not only inside it
  if (pay.how === 'both' && pay.included >= usage) usage = Math.round((pay.included * 1.4) / 10) * 10;
  const e = estimate({
    customers: 1,
    how: pay.how,
    price: pay.how === 'go' ? 0 : pay.monthly,
    included: pay.how === 'both' ? pay.included : 0,
    rate: pay.how === 'month' ? 0 : pay.rate,
    usage,
    costs: rates,
  });
  const pays = Math.round(e.make);
  const costs = Math.round(e.cost);
  const keeps = pays - costs;
  const whole = (x: number) => money(x, false);
  return (
    <p className="say" aria-live="polite">
      If a customer {verb} {usage.toLocaleString('en-US')} {k.unit}: they pay <b>{whole(pays)}</b>, it costs you {whole(costs)}, you{' '}
      {keeps < 0 ? <b className="loss">lose {whole(-keeps)}</b> : <b>keep {whole(keeps)}</b>}.
      {example && <small>Example costs, for the demo.</small>}
    </p>
  );
}
