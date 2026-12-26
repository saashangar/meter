import type { MeterSource } from './data/source';
import { SourceContext } from './data/context';
import { go, useRoute } from './lib/route';
import { session } from './lib/session';
import { Calculator } from './screens/Calculator';
import { Center } from './screens/Center';
import { Customer } from './screens/Customer';
import { MonthEnd } from './screens/MonthEnd';
import { Prices } from './screens/Prices';
import { See } from './screens/See';
import { SignIn } from './screens/SignIn';
import { DemoTag } from './ui/DemoTag';
import { Sprite } from './ui/icons';
import { OverlayProvider } from './ui/overlay';
import { Top } from './ui/Top';

// Screens that need the admin key on a real Meter; the demo has none to ask for.
const LOCKED = new Set(['center', 'c', 'month', 'prices', 'see']);

export function App({ source }: { source: MeterSource }) {
  const route = useRoute();
  const demo = source.kind === 'browser';
  const signedIn = demo || !!session.key();

  let name = route.name || (signedIn ? 'center' : 'calc');
  if (LOCKED.has(name) && !signedIn) name = 'signin';
  if (name === 'signin' && demo) name = 'center';
  if (!['calc', 'signin', ...LOCKED].includes(name) || ((name === 'c' || name === 'see') && !route.id)) {
    name = signedIn ? 'center' : 'calc';
    queueMicrotask(() => go(name));
  }

  return (
    <SourceContext.Provider value={source}>
      <OverlayProvider>
        <Sprite />
        {name !== 'signin' && name !== 'see' && <Top here={name} signedIn={signedIn} demo={demo} find={name === 'center' && route.id === 'find'} seq={route.seq} />}
        {name === 'calc' && <Calculator signedIn={signedIn} />}
        {name === 'signin' && <SignIn />}
        {name === 'center' && <Center />}
        {name === 'c' && <Customer id={route.id!} key={route.id} spot={route.spot} seq={route.seq} />}
        {name === 'see' && <See id={route.id!} key={route.id} spot={route.spot} seq={route.seq} />}
        {name === 'month' && <MonthEnd />}
        {name === 'prices' && <Prices item={route.id} seq={route.seq} />}
        {demo && <DemoTag />}
      </OverlayProvider>
    </SourceContext.Provider>
  );
}
