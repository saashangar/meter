// What a new customer's page offers for getting the first event in: a request
// to copy, and a test event it can send itself. Both follow ingest contract v1.

/** A test event is known by its id, and its one line by its item. */
export const TEST_EVENT_PREFIX = 'meter-test-';
export const TEST_ITEM = 'meter.test';

export const isTestEvent = (eventId: string) => eventId.startsWith(TEST_EVENT_PREFIX);

/** No units, so nothing is billed, and a line of zero, so nothing is cost. */
export const testEvent = (id: string) => ({
  event_id: `${TEST_EVENT_PREFIX}${id}`,
  eventType: 'API_CALL' as const,
  cost_lines: [{ item: TEST_ITEM, amount: 0 }],
});

/** A first real event for an agent of this kind. The cost is sent as an amount, so no price is needed yet. */
export function exampleEvent(kind: string) {
  const of = (units: number, item: string, amount: number, outcome: 'booked' | 'resolved') => ({
    event_id: 'evt_1',
    eventType: 'API_CALL' as const,
    units,
    outcome,
    cost_lines: [{ item, amount }],
  });
  if (kind === 'voice') return of(4, 'telephony', 0.05, 'booked');
  if (kind === 'chatbot') return of(1, 'chat_model', 0.02, 'resolved');
  if (kind === 'coding') return of(1, 'coding_model', 6.4, 'resolved');
  return of(1, 'model', 0.02, 'resolved');
}
