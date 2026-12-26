import type { ReactNode } from 'react';

/** A place named in a sentence, linked to that place. */
export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  const href = `#${to}`;
  return (
    <a
      className="textlink"
      href={href}
      onClick={(e) => {
        // the hash would not change, so say we arrived again
        if (location.hash !== href) return;
        e.preventDefault();
        dispatchEvent(new HashChangeEvent('hashchange'));
      }}
    >
      {children}
    </a>
  );
}
