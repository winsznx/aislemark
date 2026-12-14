// NYSE regular session calendar, computed without Intl time zone data so it runs the same
// on Hermes (Android) and on Bun. Holidays and early closes from nyse.com/markets/hours-calendars.

const HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19',
  '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18',
  '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]);

const EARLY_CLOSES = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

const OPEN_MINUTE = 9 * 60 + 30;
const CLOSE_MINUTE = 16 * 60;
const EARLY_CLOSE_MINUTE = 13 * 60;
const MINUTE = 60_000;

export const CALENDAR_LAST_DAY = '2027-12-31';

/** The nth Sunday of a month, as a UTC day of month. */
function nthSunday(year: number, month: number, n: number): number {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - firstWeekday) % 7) + (n - 1) * 7;
}

/** New York's offset from UTC in hours at a UTC instant: -4 in daylight time, -5 otherwise. */
export function newYorkOffsetHours(at: Date): number {
  const year = at.getUTCFullYear();
  // Daylight time runs from 02:00 local on the second Sunday of March to 02:00 local on the first Sunday of November.
  const dstStart = Date.UTC(year, 2, nthSunday(year, 2, 2), 7);
  const dstEnd = Date.UTC(year, 10, nthSunday(year, 10, 1), 6);
  const t = at.getTime();
  return t >= dstStart && t < dstEnd ? -4 : -5;
}

interface NewYorkClock {
  date: string;
  weekday: number;
  minuteOfDay: number;
}

function newYorkClock(at: Date): NewYorkClock {
  const shifted = new Date(at.getTime() + newYorkOffsetHours(at) * 60 * MINUTE);
  const iso = shifted.toISOString();
  return {
    date: iso.slice(0, 10),
    weekday: shifted.getUTCDay(),
    minuteOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

function isTradingDay(date: string, weekday: number): boolean {
  return weekday !== 0 && weekday !== 6 && !HOLIDAYS.has(date);
}

/** The UTC instant of a New York wall-clock minute on a given New York date. */
function parseDate(date: string): [number, number, number] {
  const [y = 1970, m = 1, d = 1] = date.split('-').map(Number);
  return [y, m, d];
}

function newYorkInstant(date: string, minuteOfDay: number): Date {
  const [y, m, d] = parseDate(date);
  const guess = new Date(Date.UTC(y, m - 1, d, 0, minuteOfDay));
  const offset = newYorkOffsetHours(new Date(guess.getTime() + 5 * 60 * MINUTE));
  return new Date(guess.getTime() - offset * 60 * MINUTE);
}

function addDays(date: string, days: number): { date: string; weekday: number } {
  const [y, m, d] = parseDate(date);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  return { date: next.toISOString().slice(0, 10), weekday: next.getUTCDay() };
}

export type MarketReason = 'open' | 'weekend' | 'holiday' | 'before-open' | 'after-close';

export interface MarketStatus {
  open: boolean;
  reason: MarketReason;
  /** UTC ISO time of the next regular open; null while open. */
  nextOpen: string | null;
  /** UTC ISO time of the current session's close; null while closed. */
  closesAt: string | null;
  /** Minutes until the next open or close. */
  minutesToChange: number;
  /** True when the instant is past the end of the built-in calendar. */
  calendarExpired: boolean;
}

export function marketStatus(at: Date = new Date()): MarketStatus {
  const clock = newYorkClock(at);
  const calendarExpired = clock.date > CALENDAR_LAST_DAY;
  const tradingToday = isTradingDay(clock.date, clock.weekday);
  const closeMinute = EARLY_CLOSES.has(clock.date) ? EARLY_CLOSE_MINUTE : CLOSE_MINUTE;

  if (tradingToday && clock.minuteOfDay >= OPEN_MINUTE && clock.minuteOfDay < closeMinute) {
    const closesAt = newYorkInstant(clock.date, closeMinute);
    return {
      open: true,
      reason: 'open',
      nextOpen: null,
      closesAt: closesAt.toISOString(),
      minutesToChange: Math.ceil((closesAt.getTime() - at.getTime()) / MINUTE),
      calendarExpired,
    };
  }

  let reason: MarketReason;
  if (clock.weekday === 0 || clock.weekday === 6) reason = 'weekend';
  else if (HOLIDAYS.has(clock.date)) reason = 'holiday';
  else if (clock.minuteOfDay < OPEN_MINUTE) reason = 'before-open';
  else reason = 'after-close';

  let day = { date: clock.date, weekday: clock.weekday };
  if (!(tradingToday && clock.minuteOfDay < OPEN_MINUTE)) {
    do {
      day = addDays(day.date, 1);
    } while (!isTradingDay(day.date, day.weekday));
  }
  const nextOpen = newYorkInstant(day.date, OPEN_MINUTE);
  return {
    open: false,
    reason,
    nextOpen: nextOpen.toISOString(),
    closesAt: null,
    minutesToChange: Math.ceil((nextOpen.getTime() - at.getTime()) / MINUTE),
    calendarExpired,
  };
}

/** "9h 12m", "3d 4h" or "12m". */
export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

/** Wall-clock time in Lagos (UTC+1, no daylight time) as "15:30". */
export function lagosTime(iso: string): string {
  const shifted = new Date(new Date(iso).getTime() + 60 * MINUTE);
  return shifted.toISOString().slice(11, 16);
}
