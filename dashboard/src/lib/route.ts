import { useEffect, useState } from 'react';

// Screens live in the hash: #calc, #center, #c/<customer id>, #month, #prices,
// #signin. The page never reloads; a link is just a hash.

export interface Route {
  name: string;
  id?: string;
}

const read = (): Route => {
  const [name, id] = location.hash.slice(1).split('/');
  return { name: name || '', id };
};

export function useRoute(): Route {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      setRoute(read());
      scrollTo(0, 0);
    };
    const signed = () => setRoute(read());
    addEventListener('hashchange', on);
    // signing in or out redraws the screen even when the hash stays the same
    addEventListener('meter-session', signed);
    return () => {
      removeEventListener('hashchange', on);
      removeEventListener('meter-session', signed);
    };
  }, []);
  return route;
}

export const go = (hash: string) => {
  location.hash = hash;
};
