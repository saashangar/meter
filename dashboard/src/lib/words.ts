import { OWN_TIER } from 'meter-core';

// How an event reads, from the agent's kind and the outcome label. Labels
// only: Meter never has the words that were said.

const VERBS: Record<string, Record<string, string>> = {
  voice: { booked: 'booked a visit', resolved: 'took a call', failed: 'dropped a call', none: 'took a call' },
  chatbot: { booked: 'booked someone', resolved: 'answered a chat', failed: 'missed a chat', none: 'answered a chat' },
  coding: { booked: 'finished a run', resolved: 'finished a run', failed: 'failed a run', none: 'ran' },
  image: { booked: 'made an image', resolved: 'made an image', failed: 'failed an image', none: 'made an image' },
  support: { booked: 'closed a ticket', resolved: 'closed a ticket', failed: 'handed a ticket on', none: 'took a ticket' },
};
const OTHER = { booked: 'booked', resolved: 'finished a task', failed: 'failed a task', none: 'did some work' };

export const didWhat = (kind: string, outcome: string) => (VERBS[kind] ?? OTHER)[outcome as keyof typeof OTHER] ?? OTHER.none;

/** The heading of one timeline row. */
export function eventTitle(kind: string, outcome: string, setup: boolean): string {
  if (setup) return 'Setup work';
  const t: Record<string, Record<string, string>> = {
    voice: { booked: 'Booked', resolved: 'Answered', failed: 'Call failed', none: 'Call' },
    chatbot: { booked: 'Booked', resolved: 'Chat resolved', failed: 'Chat failed', none: 'Chat' },
    coding: { booked: 'Run finished', resolved: 'Run finished', failed: 'Run failed', none: 'Run' },
  };
  return (t[kind] ?? { booked: 'Booked', resolved: 'Done', failed: 'Failed', none: 'Event' })[outcome] ?? 'Event';
}

/** What one of the agent's units is called. */
export const workNoun = (kind: string) =>
  ({ voice: 'calls', chatbot: 'chats', coding: 'runs', image: 'images', support: 'tickets' } as Record<string, string>)[kind] ?? 'work';

/** TEAM → Team */
export const tierName = (tier: string) => (tier.startsWith(OWN_TIER) ? 'their own price' : tier.charAt(0) + tier.slice(1).toLowerCase());
