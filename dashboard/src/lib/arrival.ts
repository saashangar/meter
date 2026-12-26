import { useEffect } from 'react';

/**
 * Lands a link on its spot once the screen has drawn it: opens it if it folds,
 * scrolls it into view and focuses it.
 */
export function useArrival(elementId: string | undefined, seq: number, ready: boolean) {
  useEffect(() => {
    if (!elementId || !ready) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(elementId);
      if (!el) return;
      const fold = el.querySelector<HTMLDetailsElement>(':scope > details');
      if (fold) fold.open = true;
      const target = fold?.querySelector('summary') ?? el;
      if (!target.matches('input, summary')) target.tabIndex = -1;
      el.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [elementId, seq, ready]);
}
