// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Active time
// ═══════════════════════════════════════════════════════
// Minutes of use per day, by company and by person. Minutes are all the server
// sends: no pages, no records, no clock times. Shapes of
//   GET /super-admin/active-time
//   GET /super-admin/companies/:id/active-time
// and the arithmetic the graphs need, kept here so it can be tested.

export const ACTIVE_TIME_RANGES = [7, 30, 90] as const;
export type ActiveTimeRange = (typeof ACTIVE_TIME_RANGES)[number];

export const parseRange = (raw: string | null): ActiveTimeRange =>
  ACTIVE_TIME_RANGES.find((r) => String(r) === raw) ?? 30;

export interface ActiveDay {
  /** YYYY-MM-DD, the company's own calendar day. */
  day: string;
  minutes: number;
  people: number;
}

interface ActiveTimeSpan {
  days: ActiveTimeRange;
  from: string;
  to: string;
  /** The first day anything was recorded; null when nothing has been yet. */
  recordingSince: string | null;
  series: ActiveDay[];
}

export interface CompanyActiveTimeRow {
  companyId: string;
  companyName: string;
  ownerName: string | null;
  /** YYYY-MM-DD */
  registeredDay: string;
  trialEndsAt: string | null;
  members: number;
  activePeople: number;
  minutes: number;
  activeDays: number;
  lastActiveDay: string | null;
  /** Minutes for each day of the range, oldest first. */
  series: number[];
}

export interface ActiveTimeOverview extends ActiveTimeSpan {
  totals: { minutes: number; companies: number; people: number; measured: number };
  items: CompanyActiveTimeRow[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface PersonActiveTime {
  userId: string;
  name: string;
  /** Null: no longer in the team. */
  role: string | null;
  isOwner: boolean;
  minutes: number;
  activeDays: number;
  lastActiveDay: string | null;
  series: number[];
}

export interface CompanyActiveTime extends ActiveTimeSpan {
  minutes: number;
  activeDays: number;
  activePeople: number;
  /** YYYY-MM-DD */
  registeredDay: string;
  people: PersonActiveTime[];
}

/** 0 → "0m", 45 → "45m", 120 → "2h", 125 → "2h 5m". */
export const formatMinutes = (minutes: number): string => {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  const hours = `${h.toLocaleString('en-US')}h`;
  return rest === 0 ? hours : `${hours} ${rest}m`;
};

const DAY_MS = 86_400_000;

/** Whole days between two calendar dates, free of any time zone. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** "Today", "Yesterday", "5 days ago". Days only, never a time. */
export const lastActiveLabel = (day: string | null, today: string): string => {
  if (!day) return 'No activity yet';
  const ago = daysBetween(day, today);
  if (ago <= 0) return 'Today';
  return ago === 1 ? 'Yesterday' : `${ago} days ago`;
};

/**
 * How many days of the range a company could have been active on: since it
 * registered, and since recording began. "3 of 30 days" is unfair to one that
 * signed up four days ago, and to everyone in the first month of recording.
 */
export const measuredDays = (
  span: Pick<ActiveTimeSpan, 'days' | 'to' | 'recordingSince'>,
  registeredDay: string,
): number => {
  const start = [registeredDay, span.recordingSince ?? ''].sort().at(-1)!;
  return Math.min(span.days, Math.max(1, daysBetween(start, span.to) + 1));
};

/** Days within the range that came before recording began. */
export const startsBeforeRecording = (
  span: Pick<ActiveTimeSpan, 'from' | 'recordingSince'>,
): boolean => !!span.recordingSince && span.recordingSince > span.from;

const STEPS = [5, 15, 30, 60, 120, 240, 480, 960, 1440, 2880, 4800, 9600, 19200, 38400];

/** At most four even gridlines, on round minutes or hours, covering `max`. */
export const axisTicks = (max: number): number[] => {
  const step = STEPS.find((s) => s * 4 >= max) ?? Math.ceil(max / 4 / 60) * 60;
  const n = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: n + 1 }, (_, i) => i * step);
};

/**
 * The small bars in a table row: one per day, or one per week when there are
 * too many days to see. Weeks are counted back from today, so the last bar is
 * always the last seven days; a first week with days missing is left out.
 */
export const miniBars = (series: number[]): number[] => {
  if (series.length <= 31) return series;
  const weeks: number[] = [];
  for (let end = series.length; end - 7 >= 0; end -= 7) {
    weeks.unshift(series.slice(end - 7, end).reduce((a, b) => a + b, 0));
  }
  return weeks;
};

/** The tallest small bar among these rows: the one scale they all share. */
export const miniMax = (rows: ReadonlyArray<{ series: number[] }>): number =>
  rows.reduce((max, r) => Math.max(max, ...miniBars(r.series)), 0);
