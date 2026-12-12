import { Chip } from '@/components/ui/Chip';
import { ACTIVE_TIME_RANGES, type ActiveTimeRange } from '@/models/activeTime';

export function RangeChips({
  value,
  onChange,
}: {
  value: ActiveTimeRange;
  onChange: (range: ActiveTimeRange) => void;
}) {
  return (
    <div className="flex flex-wrap gap-xs" role="group" aria-label="Period">
      {ACTIVE_TIME_RANGES.map((r) => (
        <Chip key={r} size="sm" active={value === r} onClick={() => onChange(r)}>
          {r} days
        </Chip>
      ))}
    </div>
  );
}
