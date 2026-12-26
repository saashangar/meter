import { useEffect, useState } from 'react';
import type { PriceView } from '../api/generated/models';
import { useSource } from '../data/context';
import { itemName, niceDate, unitPrice } from '../lib/format';
import { useArrival } from '../lib/arrival';
import { go } from '../lib/route';
import { Icon } from '../ui/icons';

/** What the providers charge, each price with the date it took effect. */
export function Prices({ item: wanted, seq }: { item?: string; seq: number }) {
  const source = useSource();
  const [prices, setPrices] = useState<PriceView[] | null>(null);
  useEffect(() => {
    source.prices().then(setPrices, () => setPrices([]));
  }, [source]);

  useArrival(wanted ? `price-${wanted}` : undefined, seq, !!prices);

  const now = new Date().toISOString();
  const items = [...new Set((prices ?? []).map((p) => p.item))].map((item) => {
    const rows = prices!.filter((p) => p.item === item).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    const current = rows.find((p) => p.effectiveFrom <= now) ?? rows[rows.length - 1];
    return { item, current, next: rows.find((p) => p.effectiveFrom > now), past: rows.filter((p) => p.effectiveFrom < current.effectiveFrom) };
  });

  return (
    <main className="page narrow" id="v-prices">
      <button className="btn back-btn" onClick={() => go('center')}><Icon name="back" />Command center</button>
      <div className="page-head">
        <div>
          <h1>Prices</h1>
          <p className="sub">What your providers charge you. A new price counts from its date; everything before it stays as it was.</p>
        </div>
      </div>
      <ul className="list">
        {items.map(({ item, current, next, past }) => (
          <li className="price-row" key={item} id={`price-${item}`}>
            <details>
              <summary>
                <span className="ic"><Icon name="tag" /></span>
                <span><b>{itemName(item)}</b><small>since {niceDate(current.effectiveFrom)}</small></span>
                <span className="v"><b>{unitPrice(current.unitPrice)}</b><small>a {current.unit}</small></span>
                <Icon name="down" className="chev" />
              </summary>
              <div className="body2">
                {past.length
                  ? past.map((p) => <div key={p.id}><span>from {niceDate(p.effectiveFrom)}</span><span>{unitPrice(p.unitPrice)} a {p.unit}</span></div>)
                  : <div><span>This has been the price since you started.</span></div>}
              </div>
            </details>
            {next && <div className="next"><span>Changes to {unitPrice(next.unitPrice)} on {niceDate(next.effectiveFrom)}</span></div>}
          </li>
        ))}
      </ul>
      {prices && !items.length && <p className="note"><Icon name="tag" /><span>No prices yet. Add them with the API: POST /api/v1/admin/prices.</span></p>}
    </main>
  );
}
