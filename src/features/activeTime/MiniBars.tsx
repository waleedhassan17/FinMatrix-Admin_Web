// The small graph in a table row. Every row on a page shares one scale (`max`),
// so a taller bar is more time, whoever it belongs to.

import { formatMinutes, miniBars } from '@/models/activeTime';
import { cn } from '@/lib/cn';

export function MiniBars({
  series,
  max,
  name,
  className,
}: {
  series: number[];
  /** The tallest bar on the page, from miniMax(). */
  max: number;
  name: string;
  className?: string;
}) {
  const bars = miniBars(series);
  const total = series.reduce((a, b) => a + b, 0);
  return (
    <div
      role="img"
      aria-label={`${name}: ${formatMinutes(total)} in ${series.length} days`}
      className={cn('flex h-8 w-40 items-end gap-px', className)}
    >
      {bars.map((m, i) => (
        <span
          key={i}
          className={cn('flex-1 rounded-t-[2px]', m > 0 ? 'bg-primary' : 'bg-neutral-200')}
          // A day with a minute still shows; a day with none is only a tick.
          style={{ height: m > 0 && max > 0 ? `max(3px, ${(m / max) * 100}%)` : '1px' }}
        />
      ))}
    </div>
  );
}
