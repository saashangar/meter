import { useEffect, useRef } from 'react';
import { Odometer } from '../lib/odometer';

/** The rolling counter. `cents` is the value in cents. */
export function Odo({ cents, showCents = true, label, onClick, id }: {
  cents: number | null;
  showCents?: boolean;
  label: (shown: string) => string;
  onClick?: () => void;
  id?: string;
}) {
  const el = useRef<HTMLElement>(null);
  const odo = useRef<Odometer | null>(null);
  const labelRef = useRef(label);
  labelRef.current = label;

  useEffect(() => {
    odo.current = new Odometer(el.current!, showCents, (s) => labelRef.current(s));
    return () => odo.current?.stop();
  }, [showCents]);

  useEffect(() => {
    const o = odo.current!;
    if (cents === null) return;
    if (o.value === null) {
      // roll up from zero the first time
      o.set(0, false);
      requestAnimationFrame(() => o.set(cents));
    } else o.set(cents);
  }, [cents]);

  return onClick ? (
    <button className="odo" id={id} ref={el as React.RefObject<HTMLButtonElement>} onClick={onClick} />
  ) : (
    <div className="odo" id={id} role="img" ref={el as React.RefObject<HTMLDivElement>} />
  );
}
