import { describe, expect, test } from 'bun:test';
import { formatDuration, lagosTime, marketStatus, newYorkOffsetHours } from '../../shared/nyse';

describe('NYSE calendar', () => {
  test('daylight time switches on the second Sunday of March and first Sunday of November', () => {
    expect(newYorkOffsetHours(new Date('2026-03-08T06:59:00Z'))).toBe(-5);
    expect(newYorkOffsetHours(new Date('2026-03-08T07:00:00Z'))).toBe(-4);
    expect(newYorkOffsetHours(new Date('2026-11-01T05:59:00Z'))).toBe(-4);
    expect(newYorkOffsetHours(new Date('2026-11-01T06:00:00Z'))).toBe(-5);
  });

  test('open on a winter weekday at 10:00 New York', () => {
    const s = marketStatus(new Date('2026-12-14T15:00:00Z'));
    expect(s.open).toBe(true);
    expect(s.closesAt).toBe('2026-12-14T21:00:00.000Z');
  });

  test('Sunday night points at Monday 09:30 New York, 15:30 Lagos in winter', () => {
    const s = marketStatus(new Date('2026-12-14T02:48:00Z'));
    expect(s.open).toBe(false);
    expect(s.reason).toBe('weekend');
    expect(s.nextOpen).toBe('2026-12-14T14:30:00.000Z');
    expect(lagosTime(s.nextOpen!)).toBe('15:30');
    expect(formatDuration(s.minutesToChange)).toBe('11h 42m');
  });

  test('summer open is 14:30 Lagos', () => {
    const s = marketStatus(new Date('2026-06-15T12:00:00Z'));
    expect(s.open).toBe(false);
    expect(s.reason).toBe('before-open');
    expect(lagosTime(s.nextOpen!)).toBe('14:30');
  });

  test('Christmas Eve closes early and Christmas is skipped', () => {
    const eve = marketStatus(new Date('2026-12-24T17:30:00Z'));
    expect(eve.open).toBe(true);
    expect(eve.closesAt).toBe('2026-12-24T18:00:00.000Z');
    const after = marketStatus(new Date('2026-12-24T18:30:00Z'));
    expect(after.open).toBe(false);
    expect(after.nextOpen).toBe('2026-12-28T14:30:00.000Z');
  });

  test('a holiday reports holiday', () => {
    expect(marketStatus(new Date('2027-01-18T16:00:00Z')).reason).toBe('holiday');
  });
});
