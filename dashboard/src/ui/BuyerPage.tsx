import { useState } from 'react';
import type { BuyerRowView, BuyerView } from '../api/generated/models';
import { duration, money, monthName } from '../lib/format';
import { Icon } from './icons';

// The page a founder's customer opens from their link. It shows only what
// the buyer API returns, which never holds cost, margin, providers or prices.

const DID: Record<string, { what: string; many: string; done: string }> = {
  voice: { what: 'receptionist', many: 'calls answered', done: 'Answered' },
  chatbot: { what: 'assistant', many: 'chats answered', done: 'Answered' },
  coding: { what: 'coding agent', many: 'runs done', done: 'Done' },
};
const OUTCOME: Record<string, string> = { booked: 'Booked', failed: 'Missed', resolved: '', none: '' };

const when = (iso: string | Date) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

function Rows({ rows, did, total }: { rows: BuyerRowView[]; did: (typeof DID)[string]; total: number }) {
  return (
    <>
      <ul className="rows">
        {rows.map((r, i) => (
          <li key={i}>
            <span>{when(r.at)}</span>
            <span>{r.durationMs !== undefined ? duration(r.durationMs) : ''}</span>
            <span>{OUTCOME[r.outcome] || did.done}</span>
          </li>
        ))}
      </ul>
      <div className="rows"><p>{rows.length < total ? `Latest ${rows.length} of ${total.toLocaleString('en-US')}. ` : ''}Times and outcomes only.</p></div>
    </>
  );
}

export function BuyerPage({ view }: { view: BuyerView }) {
  const did = DID[view.agentKind] ?? { what: 'agent', many: 'tasks done', done: 'Done' };
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const first = view.customerName.split(/[’']/)[0];
  const flat = view.bill.includedUnits === 0;
  const usedShare = flat ? 100 : Math.min(100, (view.bill.usedUnits / view.bill.includedUnits) * 100);
  return (
    <div className="phone">
      <div className="logo">
        <svg viewBox="0 0 42 42" aria-hidden="true"><rect width="42" height="42" rx="15" fill="#0E5966" /><path d="M10 24q5.5-13 11 0t11 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></svg>
        {view.brandName ?? 'Your provider'}
      </div>
      <h1>Hi {first}, here's your {monthName(view.month)}</h1>
      <p className="sub">What your {did.what} did at {view.customerName}.</p>
      <button className="big" aria-expanded={open === 'all'} aria-controls="r-all" onClick={() => toggle('all')}>
        <b>{view.handled.toLocaleString('en-US')}</b><span>{did.many}<Icon name="down" className="ch" /></span>
      </button>
      <div id="r-all" hidden={open !== 'all'}><Rows rows={view.recent} did={did} total={view.handled} /></div>
      {(view.agentKind === 'voice' || view.agentKind === 'chatbot') && <div className="pair">
        <button className="stat" aria-expanded={open === 'booked'} aria-controls="r-booked" onClick={() => toggle('booked')}>
          <i><Icon name="calendar" /></i><span>Appointments booked</span><b>{view.booked.toLocaleString('en-US')}</b><Icon name="down" className="ch" />
        </button>
        <div id="r-booked" hidden={open !== 'booked'}><Rows rows={view.recentBooked} did={did} total={view.booked} /></div>
      </div>}
      <div className="bill">
        <div className="r"><span>Your bill so far</span><b>{money(view.bill.amount)}</b></div>
        <p>{monthName(view.month)}, {view.bill.planName} plan</p>
        <div className="bar" role="img" aria-label={flat ? 'A flat plan' : `${Math.round(usedShare)}% of the plan used`}><i style={{ width: `${usedShare}%` }} /></div>
        <div className="used">
          <span>{flat ? 'One price, however much you use' : `${view.bill.usedUnits.toLocaleString('en-US')} of ${view.bill.includedUnits.toLocaleString('en-US')} included used`}</span>
        </div>
        <p className="still-moving">This can still change before {monthName(view.month)} ends.</p>
      </div>
    </div>
  );
}
