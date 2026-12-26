import { ValidationPipe } from '@nestjs/common';
import { exampleEvent, isTestEvent, testEvent } from 'meter-core';
import { CreateUsageEventDto } from '../../src/modules/usage/dto/index.dto';

// the events a new customer's page offers must pass ingest as the server runs it
const pipe = new ValidationPipe({
  transform: true,
  transformOptions: { enableImplicitConversion: true },
  whitelist: true,
  forbidNonWhitelisted: true,
});
const accept = (body: unknown) => pipe.transform(body, { type: 'body', metatype: CreateUsageEventDto });

describe('first events', () => {
  it.each(['voice', 'chatbot', 'coding', 'other'])('accepts the %s example request', async (kind) => {
    await expect(accept(exampleEvent(kind))).resolves.toBeDefined();
    expect(isTestEvent(exampleEvent(kind).event_id)).toBe(false);
  });

  it('accepts the test event, which bills nothing and costs nothing', async () => {
    const sent = testEvent('abc');
    await expect(accept(sent)).resolves.toBeDefined();
    expect(isTestEvent(sent.event_id)).toBe(true);
    expect('units' in sent).toBe(false);
    expect(sent.cost_lines.map((l) => l.amount)).toEqual([0]);
  });
});
