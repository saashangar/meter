import { useEffect, useRef, useState } from 'react';
import type { MarginsView } from '../api/generated/models';
import { useSource } from '../data/context';
import { money, thisMonth } from '../lib/format';
import { useArrival } from '../lib/arrival';
import { go } from '../lib/route';
import { session } from '../lib/session';
import { openAddCustomer } from '../screens/AddCustomer';
import { openBuyerPage, openCaps, openLevers } from '../screens/Brake';
import { DroidSmall } from './droid';
import { useOverlay } from './overlay';
import { Icon, kindIcon, type IconName } from './icons';

type MenuRow = [hash: string | null, icon: IconName, label: string];
const MENU: MenuRow[] = [
  ['center', 'home', 'Command center'],
  ['month', 'invoice', 'Month end'],
  ['prices', 'tag', 'Prices'],
  ['calc', 'calc', 'Calculator'],
];
// dialogs: what your app lets Meter change, every cap, and the page your buyer sees
const BRAKE: [IconName, string, typeof openLevers][] = [
  ['levers', 'Levers', openLevers],
  ['gauge', 'Caps', openCaps],
  ['eye', 'Buyer page', openBuyerPage],
];

export function Top({ here, signedIn, demo, find, seq }: { here: string; signedIn: boolean; demo: boolean; find: boolean; seq: number }) {
  useArrival(find ? 'q' : undefined, seq, signedIn);
  const calc = here === 'calc';
  return (
    <header className="top" id="top">
      <button className="brand" onClick={() => go(signedIn ? 'center' : 'calc')} title="Command center">
        <i><DroidSmall /></i>Meter
      </button>
      {calc || !signedIn ? (
        <>
          <span className="grow" />
          {signedIn ? (
            <button className="btn quiet" onClick={() => go('center')}>Command center</button>
          ) : (
            <button className="btn quiet" onClick={() => go('signin')}>Sign in</button>
          )}
        </>
      ) : (
        <>
          <Search />
          <Menu here={here} demo={demo} />
        </>
      )}
    </header>
  );
}

function Search() {
  const source = useSource();
  const overlay = useOverlay();
  const [q, setQ] = useState('');
  const [all, setAll] = useState<MarginsView | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // the month's customers, loaded once the founder starts typing
  useEffect(() => {
    if (q && !all) source.margins(thisMonth()).then(setAll, () => undefined);
  }, [q, all, source]);
  useEffect(() => {
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('click', away);
    return () => removeEventListener('click', away);
  }, []);

  const term = q.trim().toLowerCase();
  const hits = term && all ? all.customers.filter((c) => c.customerName.toLowerCase().includes(term)).slice(0, 8) : [];
  const kindOf = (agentId: string) => all?.agents.find((a) => a.agentId === agentId)?.kind ?? 'other';
  const pick = (id: string) => {
    setQ('');
    setOpen(false);
    go(`c/${id}`);
  };

  return (
    <div className="search" id="search" ref={box}>
      <label>
        <Icon name="search" />
        <span className="sr">Find a customer</span>
        <input
          id="q"
          type="text"
          placeholder="Find a customer"
          autoComplete="off"
          role="combobox"
          aria-expanded={open && !!term}
          aria-controls="results"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          // read again: a customer may have been added since
          onFocus={() => setAll(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hits[0]) pick(hits[0].customerId);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
      </label>
      <button className="btn icon plus" id="addBtn" aria-label="Add a customer" title="Add a customer" onClick={() => openAddCustomer(overlay, source)}>
        <Icon name="plus" />
      </button>
      <ul className="results" id="results" role="listbox" hidden={!open || !term}>
        {all && !hits.length && <li className="none">No customer by that name.</li>}
        {hits.map((c, i) => (
          <li role="option" aria-selected={i === 0} key={c.customerId}>
            <button className={i === 0 ? 'on' : ''} onClick={() => pick(c.customerId)}>
              <span className="agent-ic"><Icon name={kindIcon(kindOf(c.agentId))} /></span>
              <span>
                {c.customerName}
                <small>{c.agentName}{c.losing ? `, losing ${money(c.loss, false)}` : ''}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Menu({ here, demo }: { here: string; demo: boolean }) {
  const [open, setOpen] = useState(false);
  const overlay = useOverlay();
  const source = useSource();
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('click', away);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('click', away);
      removeEventListener('keydown', esc);
    };
  }, []);
  const to = (hash: string) => {
    setOpen(false);
    go(hash);
  };
  return (
    <div className="menu-wrap" id="menuWrap" ref={wrap}>
      <button className="btn quiet" id="menuBtn" aria-label="Menu" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
        <Icon name="menu" />
        <span className="txt-wide">Menu</span>
      </button>
      <div className="menu" id="menu" hidden={!open}>
        {MENU.map(([hash, icon, label]) => (
          <button key={label} aria-current={hash === here ? 'page' : undefined} onClick={() => to(hash!)}>
            <Icon name={icon} />{label}
          </button>
        ))}
        <p>Your app</p>
        {BRAKE.map(([icon, label, open]) => (
          <button key={label} onClick={() => { setOpen(false); open(overlay, source); }}>
            <Icon name={icon} />{label}
          </button>
        ))}
        <p />
        {demo ? (
          <a className="menu-link" href="/"><Icon name="back" />About Meter</a>
        ) : (
          <button
            onClick={() => {
              session.signOut();
              to('signin');
            }}
          >
            <Icon name="out" />Sign out
          </button>
        )}
      </div>
    </div>
  );
}
