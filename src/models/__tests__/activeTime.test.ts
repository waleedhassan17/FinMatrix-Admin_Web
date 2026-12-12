import { describe, expect, it } from 'vitest';

import {
  axisTicks,
  formatMinutes,
  lastActiveLabel,
  measuredDays,
  miniBars,
  miniMax,
  parseRange,
  startsBeforeRecording,
} from '@/models/activeTime';

describe('formatMinutes', () => {
  it.each([
    [0, '0m'],
    [45, '45m'],
    [60, '1h'],
    [125, '2h 5m'],
    [60_061, '1,001h 1m'],
  ])('%i → %s', (m, s) => expect(formatMinutes(m)).toBe(s));
});

describe('lastActiveLabel', () => {
  it('says days, whatever the time zone of the browser', () => {
    expect(lastActiveLabel('2026-12-13', '2026-12-13')).toBe('Today');
    expect(lastActiveLabel('2026-12-12', '2026-12-13')).toBe('Yesterday');
    expect(lastActiveLabel('2026-11-30', '2026-12-13')).toBe('13 days ago');
    expect(lastActiveLabel(null, '2026-12-13')).toBe('No activity yet');
  });
});

describe('days measured', () => {
  const span = { days: 30 as const, from: '2026-11-14', to: '2026-12-13' };
  it('counts only the days since recording began', () => {
    const old = '2025-01-01';
    expect(measuredDays({ ...span, recordingSince: '2026-12-13' }, old)).toBe(1);
    expect(measuredDays({ ...span, recordingSince: '2026-12-09' }, old)).toBe(5);
    expect(measuredDays({ ...span, recordingSince: '2026-10-01' }, old)).toBe(30);
  });
  it('and only the days since the company registered', () => {
    const since = '2026-10-01';
    expect(measuredDays({ ...span, recordingSince: since }, '2026-12-05')).toBe(9);
    expect(measuredDays({ ...span, recordingSince: '2026-12-09' }, '2026-12-05')).toBe(5);
    expect(measuredDays({ ...span, recordingSince: null }, '2026-12-13')).toBe(1);
  });
  it('knows when the graph starts before recording did', () => {
    expect(startsBeforeRecording({ ...span, recordingSince: '2026-12-09' })).toBe(true);
    expect(startsBeforeRecording({ ...span, recordingSince: '2026-11-14' })).toBe(false);
    expect(startsBeforeRecording({ ...span, recordingSince: null })).toBe(false);
  });
});

describe('axisTicks', () => {
  it.each([0, 1, 14, 59, 61, 200, 479, 1000, 5000, 70_000, 400_000])(
    'covers %i in at most five even, whole ticks',
    (max) => {
      const t = axisTicks(max);
      expect(t[0]).toBe(0);
      expect(t.at(-1)).toBeGreaterThanOrEqual(max);
      expect(t.length).toBeGreaterThanOrEqual(2);
      expect(t.length).toBeLessThanOrEqual(5);
    },
  );
});

describe('miniBars', () => {
  it('one bar a day up to a month', () => {
    expect(miniBars([1, 0, 3])).toEqual([1, 0, 3]);
  });
  it('weeks for 90 days, the last one ending today', () => {
    const series = Array.from({ length: 90 }, (_, i) => (i === 89 ? 10 : 1));
    const bars = miniBars(series);
    expect(bars).toHaveLength(12);
    expect(bars.at(-1)).toBe(16);
    expect(bars[0]).toBe(7);
  });
  it('one scale for every row on the page', () => {
    expect(miniMax([{ series: [1, 9] }, { series: [4, 2] }])).toBe(9);
    expect(miniMax([])).toBe(0);
  });
});

it('an unknown period in the URL is 30 days', () => {
  expect(parseRange('7')).toBe(7);
  expect(parseRange('12')).toBe(30);
  expect(parseRange(null)).toBe(30);
});
