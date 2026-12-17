import { useMemo } from 'react';
import { apiSource } from './data/api';
import { SourceContext } from './data/context';
import { go, useRoute } from './lib/route';
import { session } from './lib/session';
import { Calculator } from './screens/Calculator';
import { Center } from './screens/Center';
import { Customer } from './screens/Customer';
import { MonthEnd } from './screens/MonthEnd';
import { Prices } from './screens/Prices';
import { SignIn } from './screens/SignIn';
import { Sprite } from './ui/icons';
import { OverlayProvider } from './ui/overlay';
import { Top } from './ui/Top';

// Screens that need the admin key; the calculator and sign in don't.
const LOCKED = new Set(['center', 'c', 'month', 'prices']);

export function App() {
  const route = useRoute();
  const source = useMemo(() => apiSource(session.key), []);
  const signedIn = !!session.key();

  let name = route.name || (signedIn ? 'center' : 'calc');
  if (LOCKED.has(name) && !signedIn) name = 'signin';
  if (!['calc', 'signin', ...LOCKED].includes(name) || (name === 'c' && !route.id)) {
    name = signedIn ? 'center' : 'calc';
    queueMicrotask(() => go(name));
  }

  return (
    <SourceContext.Provider value={source}>
      <OverlayProvider>
        <Sprite />
        {name !== 'signin' && <Top here={name} signedIn={signedIn} />}
        {name === 'calc' && <Calculator signedIn={signedIn} />}
        {name === 'signin' && <SignIn />}
        {name === 'center' && <Center />}
        {name === 'c' && <Customer id={route.id!} key={route.id} />}
        {name === 'month' && <MonthEnd />}
        {name === 'prices' && <Prices />}
      </OverlayProvider>
    </SourceContext.Provider>
  );
}
