import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { BuyerView } from './api/generated/models';
import { buyerView } from './api/generated/buyer/buyer';
import { BuyerPage } from './ui/BuyerPage';
import { Sprite } from './ui/icons';
import './styles/fonts.css';
import './styles/meter.css';
import './styles/app.css';
import './styles/brake.css';

// The buyer's link: /p/#<token>. The token sits after the #, so it never
// reaches a server log or a Referer header; it goes to the API in a header.

function Page() {
  const [view, setView] = useState<BuyerView | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const token = location.hash.slice(1);
    if (!token) return setGone(true);
    buyerView({ headers: { 'x-buyer-token': token } }).then((r) => {
      setView(r.data);
      document.title = `${r.data.customerName}: your ${new Date(r.data.month + '-01T00:00:00Z').toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
    }, () => setGone(true));
  }, []);
  return (
    <main className="see buyer-only">
      <Sprite />
      {view && <BuyerPage view={view} />}
      {gone && <div className="phone"><h1>This link has stopped working</h1><p className="sub">Ask whoever sent it for a new one.</p></div>}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
