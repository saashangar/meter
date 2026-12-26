import { exampleEvent, isTestEvent } from 'meter-core';
import { useEffect, useState } from 'react';
import type { TimelineEventView } from '../api/generated/models';
import { useSource } from '../data/context';
import { money, thisMonth } from '../lib/format';
import { go } from '../lib/route';
import { DroidReady } from '../ui/droid';
import { Icon } from '../ui/icons';
import { copyText, useOverlay } from '../ui/overlay';

const POLL_MS = 3000;

/** Under a new customer's key: a request to copy, and a wait for the first event. */
export function Connect({ id, apiKey, kind, onLanded }: { id: string; apiKey: string; kind: string; onLanded: () => void }) {
  const source = useSource();
  const overlay = useOverlay();
  const [first, setFirst] = useState<TimelineEventView | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const curl = [
    `curl ${location.origin}/api/v1/usage \\`,
    `  -H "x-api-key: ${apiKey}" \\`,
    '  -H "content-type: application/json" \\',
    `  -d '${JSON.stringify(exampleEvent(kind))}'`,
  ].join('\n');

  useEffect(() => {
    if (first) return;
    let live = true;
    const look = () =>
      source.timeline(id, thisMonth()).then((v) => {
        // a real event says more than a test, when both have arrived
        const found = v.events.find((e) => !isTestEvent(e.eventId)) ?? v.events[0];
        if (!live || !found) return;
        setFirst(found);
        onLanded();
      }, () => undefined);
    void look();
    const t = setInterval(() => !document.hidden && void look(), POLL_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [source, id, first, round, onLanded]);

  const send = async () => {
    setBusy(true);
    try {
      await source.sendTestEvent(id, apiKey);
      setRound((r) => r + 1);
    } catch {
      overlay.toast('The test call didn’t arrive. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const test = first && isTestEvent(first.eventId);
  return (
    <>
      <div className="curl">
        <pre tabIndex={0} aria-label="Example request"><code>{curl}</code></pre>
        <button className="btn" onClick={() => copyText(curl).then((ok) => overlay.toast(ok ? 'Request copied' : 'Couldn’t copy. Select it and copy it by hand.'))}><Icon name="copy" />Copy</button>
      </div>
      <p className="numbers-only"><Icon name="lock" />Counts, costs and outcomes only. Never send prompts, transcripts or message text.</p>
      <div className="arrive" aria-live="polite">
        <DroidReady />
        {first ? (
          <>
            <h3>It works</h3>
            <p><Icon name="check" /><b>{test ? 'Test call received' : 'First call received'}</b></p>
            <p>{test ? 'It costs nothing and isn’t billed.' : `${money(first.cost.total)}, ${first.costLines.length} cost ${first.costLines.length === 1 ? 'line' : 'lines'}.`}</p>
            <button className="btn dark" onClick={() => go('center')}>Go to the command center</button>
          </>
        ) : (
          <>
            <h3>Waiting for the first call</h3>
            <p>Run your code, or let Meter send one so you can see it arrive.</p>
            {source.kind === 'browser' && <p>The demo has no server, so only the button works here.</p>}
            <button className="btn dark" onClick={() => void send()} disabled={busy}><Icon name="bolt" />Send a test call</button>
          </>
        )}
      </div>
    </>
  );
}
