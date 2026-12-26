import { useEffect, useState } from 'react';

// Screens live in the hash: #calc, #center, #c/<customer id>, #month, #prices,
// #signin. The page never reloads; a link is just a hash. A link inside a
// sentence may also name a spot on the screen: #prices/<item>, #c/<id>/cap.

export interface Route {
  name: string;
  id?: string;
  spot?: string;
  /** counts arrivals, so following the same link again lands again */
  seq: number;
}

let seq = 0;
const plain = (part: string | undefined) => {
  try {
    return part && decodeURIComponent(part);
  } catch {
    return part;
  }
};
const read = (): Route => {
  const [name, id, spot] = location.hash.slice(1).split('/');
  return { name: name || '', id: plain(id), spot, seq };
};

/** Every spot a sentence can link to. */
export const spots = {
  price: (item: string) => `prices/${encodeURIComponent(item)}`,
  cap: (customerId: string) => `c/${customerId}/cap`,
  plan: (customerId: string) => `c/${customerId}/plan`,
  brand: (customerId: string) => `see/${customerId}/brand`,
  find: 'center/find',
};

export function useRoute(): Route {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      seq++;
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
