import { SPRITE } from './sprite.html';

export type IconName =
  | 'phone' | 'chat' | 'code' | 'image' | 'buoy' | 'search' | 'levers' | 'calc' | 'back' | 'x'
  | 'check' | 'undo' | 'tag' | 'pause' | 'clock' | 'calendar' | 'refresh' | 'stop' | 'swap'
  | 'down' | 'copy' | 'alert' | 'moon' | 'eye' | 'lock' | 'plus' | 'minus' | 'rows' | 'menu'
  | 'home' | 'invoice' | 'gear' | 'pencil' | 'other' | 'plug' | 'key' | 'out' | 'bolt'
  | 'download' | 'bell' | 'hook' | 'trend' | 'person' | 'gauge' | 'both' | 'later';

export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <svg className={`i ${className}`.trim()} aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}

/** Drawn once at the root; every Icon points into it. */
export function Sprite() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: SPRITE }} />
  );
}

/** The face that stands for each kind of agent. */
export function kindIcon(kind: string): IconName {
  return ({ voice: 'phone', chatbot: 'chat', coding: 'code', image: 'image', support: 'buoy' } as Record<string, IconName>)[kind] ?? 'other';
}

export const kindName = (kind: string) =>
  ({ voice: 'Voice agent', chatbot: 'Chatbot', coding: 'Coding agent', image: 'Image gen', support: 'Support bot' } as Record<string, string>)[kind] ?? 'Agent';
