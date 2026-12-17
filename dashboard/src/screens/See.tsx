import { useEffect, useState } from 'react';
import type { BuyerView } from '../api/generated/models';
import { useSource } from '../data/context';
import { go } from '../lib/route';
import { BuyerPage } from '../ui/BuyerPage';
import { Icon } from '../ui/icons';

/** See what the customer sees: their page, framed as the phone they open it on. */
export function See({ id }: { id: string }) {
  const source = useSource();
  const [view, setView] = useState<BuyerView | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    source.buyerPreview(id).then(setView, () => setMissing(true));
  }, [source, id]);
  return (
    <main className="see" id="v-see">
      <div className="over">
        <button className="btn" onClick={() => go(`c/${id}`)}><Icon name="back" />Back</button>
        <p>{view ? `This is the page ${view.customerName} opens on their phone. Your name, their results. Never your cost.` : missing ? 'No such customer.' : ''}</p>
        <button className="btn icon" onClick={() => go('center')} aria-label="Command center" title="Command center"><Icon name="home" /></button>
      </div>
      {view && <BuyerPage view={view} />}
    </main>
  );
}
