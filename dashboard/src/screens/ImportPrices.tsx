import { useState } from 'react';
import { useSource } from '../data/context';
import { itemName, niceDate, unitPrice } from '../lib/format';
import { reviewImport, type Review } from '../lib/priceImport';
import { Icon } from '../ui/icons';
import { DialogHead, useOverlay } from '../ui/overlay';

export function openImport(overlay: ReturnType<typeof useOverlay>, source: ReturnType<typeof useSource>, saved: () => void) {
  overlay.open('Import prices', (close) => <ImportPrices close={close} source={source} saved={saved} toast={overlay.toast} />);
}

/** Paste or pick a file, look at what would change, then save. */
function ImportPrices({ close, source, saved, toast }: {
  close: () => void; source: ReturnType<typeof useSource>; saved: () => void; toast: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [review, setReview] = useState<Extract<Review, { rows: unknown }> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const look = async () => {
    setError('');
    try {
      const [prices, items] = await Promise.all([source.prices(), source.costItems()]);
      const r = reviewImport(text, prices, items);
      if ('error' in r) setError(r.error);
      else setReview(r);
    } catch {
      setError("Can't reach the Meter API.");
    }
  };

  const save = async () => {
    setBusy(true);
    const failed: string[] = [];
    let done = 0;
    for (const r of review!.rows) {
      try {
        await source.addPrice({ item: r.item, unit: r.unit, unitPrice: r.price, effectiveFrom: `${r.since}T00:00:00.000Z` });
        done++;
      } catch {
        failed.push(r.item);
      }
    }
    saved();
    if (failed.length) {
      setBusy(false);
      setReview(null);
      return setError(`Saved ${done}. These didn't save: ${failed.join(', ')}. Your text is still here.`);
    }
    toast(`${done} new ${done === 1 ? 'price' : 'prices'} saved`);
    close();
  };

  return (
    <>
      <DialogHead title="Import prices" close={close} />
      {!review ? (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void look(); }} noValidate>
          <label className="f">Paste a price list (JSON)
            <span className="field area"><textarea name="json" rows={8} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder='[{"item": "telephony", "unit": "minute", "price": 0.012, "since": "2026-01-01"}]' data-autofocus /></span>
          </label>
          <label className="f">Or pick a file
            <input type="file" accept=".json,application/json" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setText(await file.text()); }} />
          </label>
          {error && <p className="err" role="alert">{error}</p>}
          <div className="acts">
            <button type="button" className="btn" onClick={close}>Not now</button>
            <button className="btn dark" disabled={!text.trim()}><Icon name="eye" />Review</button>
          </div>
        </form>
      ) : (
        <div className="form">
          {review.rows.length > 0 && (
            <div className="tbl-wrap">
              <table className="rows-tbl diff">
                <thead><tr><th>Item</th><th>Old → new</th><th>Since</th></tr></thead>
                <tbody>
                  {review.rows.map((r) => (
                    <tr key={`${r.item} ${r.since}`}>
                      <td>
                        {itemName(r.item)}
                        <small>a {r.unit}{r.source && <> · <a className="textlink" href={r.source} target="_blank" rel="noopener noreferrer">source</a></>}</small>
                        {r.warnings.map((w) => <small className="warn" key={w}><Icon name="alert" />{w}</small>)}
                      </td>
                      <td>{r.old === null ? 'none' : unitPrice(r.old)} → <b>{unitPrice(r.price)}</b></td>
                      <td>{niceDate(`${r.since}T00:00:00Z`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {review.refused.length > 0 && (
            <ul className="refused" aria-label="Not imported">
              {review.refused.map((r, i) => <li key={i}><b>{r.label}</b>: {r.why}</li>)}
            </ul>
          )}
          <p className="stamp">Each one is saved as a new dated price. Nothing is overwritten.</p>
          <div className="acts">
            <button className="btn" onClick={() => setReview(null)}><Icon name="back" />Edit</button>
            <button className="btn dark" disabled={busy || !review.rows.length} onClick={() => void save()}>
              <Icon name="check" />Save {review.rows.length} {review.rows.length === 1 ? 'price' : 'prices'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
