// ═══════════════════════════════════════════════════════
// FinMatrix Admin — active time per day, as bars
// ═══════════════════════════════════════════════════════
// One series, so no legend: the card's heading says whose time it is. Every
// day of the range has a slot, so a gap is a day without activity.

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { axisTicks, formatMinutes, type ActiveDay } from '@/models/activeTime';
import { colors, typography } from '@/theme/tokens';
import { formatDayMonth } from '@/utils/date';

const AXIS_TICK = {
  fill: colors.textTertiary,
  fontSize: typography.caption.fontSize,
} as const;

const weekday = (day: string): string =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' });

function DayTooltip({
  active,
  payload,
  showPeople,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: ActiveDay }>;
  showPeople: boolean;
}) {
  const d = payload?.[0]?.payload;
  if (!active || !d) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-sm py-xs shadow-md">
      <p className="text-caption text-text-secondary">
        {weekday(d.day)} {formatDayMonth(d.day)}
      </p>
      <p className="text-label-lg text-text-primary tabular">
        {d.minutes > 0 ? formatMinutes(d.minutes) : 'No activity'}
      </p>
      {showPeople && d.people > 0 && (
        <p className="text-caption text-text-secondary">
          {d.people} {d.people === 1 ? 'person' : 'people'}
        </p>
      )}
    </div>
  );
}

export function ActiveTimeChart({
  series,
  label,
  showPeople = true,
}: {
  series: ActiveDay[];
  /** What the graph shows, for a screen reader. */
  label: string;
  /** Off when the graph is one person's. */
  showPeople?: boolean;
}) {
  const max = Math.max(0, ...series.map((s) => s.minutes));
  const ticks = axisTicks(max);
  return (
    <div className="h-56" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={series} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={colors.borderLight} />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={{ stroke: colors.border }}
            tick={AXIS_TICK}
            tickFormatter={(v: string) => formatDayMonth(v)}
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={52}
            tick={AXIS_TICK}
            ticks={ticks}
            domain={[0, ticks[ticks.length - 1]]}
            tickFormatter={(v: number) => formatMinutes(v)}
          />
          <Tooltip
            cursor={{ fill: colors.neutral100 }}
            content={<DayTooltip showPeople={showPeople} />}
          />
          <Bar
            dataKey="minutes"
            fill={colors.primary}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
