import { getNextPeriodEndDate } from '../../src/modules/usage/period';

const endOf = (start: string) =>
  getNextPeriodEndDate(new Date(start)).toISOString();

describe('billing period end', () => {
  it.each([
    ['2026-12-15T10:00:00.000Z', '2026-12-31T23:59:59.999Z'],
    ['2027-01-31T10:00:00.000Z', '2027-01-31T23:59:59.999Z'],
    ['2028-02-29T10:00:00.000Z', '2028-02-29T23:59:59.999Z'],
    ['2026-11-30T10:00:00.000Z', '2026-11-30T23:59:59.999Z'],
    ['2027-06-14T10:00:00.000Z', '2027-06-30T23:59:59.999Z'],
  ])('a period starting %s ends %s', (start, end) => {
    expect(endOf(start)).toBe(end);
  });

  it('follows December with January of the next year', () => {
    const december = getNextPeriodEndDate(new Date('2026-12-15T10:00:00Z'));
    const next = new Date(december.getTime() + 1);
    expect(next.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(getNextPeriodEndDate(next).toISOString()).toBe(
      '2027-01-31T23:59:59.999Z',
    );
  });
});
