import { useEffect, useState } from 'react';
import type { BuyerView } from '../api/generated/models';
import { useSource } from '../data/context';
import { go, spots } from '../lib/route';
import { BuyerPage } from '../ui/BuyerPage';
import { Icon } from '../ui/icons';
import { useOverlay } from '../ui/overlay';
import { TextLink } from '../ui/TextLink';
import { openBuyerPage } from './Brake';

/** See what the customer sees: their page, framed as the phone they open it on. */
export function See({ id, spot, seq }: { id: string; spot?: string; seq: number }) {
  const source = useSource();
  const overlay = useOverlay();
  const [view, setView] = useState<BuyerView | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    source.buyerPreview(id).then(setView, () => setMissing(true));
  }, [source, id]);
  // the name on the page is set in the Buyer page dialog
  useEffect(() => {
    if (spot === 'brand') openBuyerPage(overlay, source);
    // once for each arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot, seq]);
  return (
    <main className="see" id="v-see">
      <div className="over">
        <button className="btn" onClick={() => go(`c/${id}`)}><Icon name="back" />Back</button>
        <p>{view ? <>This is the page {view.customerName} opens on their phone. <TextLink to={spots.brand(id)}>Your name</TextLink>, their results. Never your cost.</> : missing ? 'No such customer.' : ''}</p>
        <button className="btn icon" onClick={() => go('center')} aria-label="Command center" title="Command center"><Icon name="home" /></button>
      </div>
      {view && <BuyerPage view={view} />}
    </main>
  );
}
