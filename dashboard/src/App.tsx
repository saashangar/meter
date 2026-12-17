import type { MeterSource } from './data/source';
import { SourceContext } from './data/context';
import { go, useRoute } from './lib/route';
import { session } from './lib/session';
import { Calculator } from './screens/Calculator';
import { Center } from './screens/Center';
import { Customer } from './screens/Customer';
import { MonthEnd } from './screens/MonthEnd';
import { Prices } from './screens/Prices';
import { SignIn } from './screens/SignIn';
import { DemoTag } from './ui/DemoTag';
import { Sprite } from './ui/icons';
import { OverlayProvider } from './ui/overlay';
import { Top } from './ui/Top';

// Screens that need the admin key on a real Meter; the demo has none to ask for.
const LOCKED = new Set(['center', 'c', 'month', 'prices']);

export function App({ source }: { source: MeterSource }) {
  const route = useRoute();
  const demo = source.kind === 'browser';
  const signedIn = demo || !!session.key();

  let name = route.name || (signedIn ? 'center' : 'calc');
  if (LOCKED.has(name) && !signedIn) name = 'signin';
  if (name === 'signin' && demo) name = 'center';
  if (!['calc', 'signin', ...LOCKED].includes(name) || (name === 'c' && !route.id)) {
    name = signedIn ? 'center' : 'calc';
    queueMicrotask(() => go(name));
  }

  return (
    <SourceContext.Provider value={source}>
      <OverlayProvider>
        <Sprite />
        {name !== 'signin' && <Top here={name} signedIn={signedIn} demo={demo} />}
        {name === 'calc' && <Calculator signedIn={signedIn} />}
        {name === 'signin' && <SignIn />}
        {name === 'center' && <Center />}
        {name === 'c' && <Customer id={route.id!} key={route.id} />}
        {name === 'month' && <MonthEnd />}
        {name === 'prices' && <Prices />}
        {demo && <DemoTag />}
      </OverlayProvider>
    </SourceContext.Provider>
  );
}
