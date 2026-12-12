// ═══════════════════════════════════════════════════════
// FinMatrix Admin — one company's active time, by person
// ═══════════════════════════════════════════════════════
// The graph is the whole team until a person is picked from the list under
// it; then it is theirs. Minutes per day, and nothing about what they did.

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import {
  formatMinutes,
  lastActiveLabel,
  measuredDays,
  miniMax,
  type ActiveDay,
  type ActiveTimeRange,
  type PersonActiveTime,
} from '@/models/activeTime';
import { getCompanyActiveTime } from '@/networks/superAdmin/activeTimeNetwork';

import { ActiveTimeChart } from './ActiveTimeChart';
import { MiniBars } from './MiniBars';
import { RangeChips } from './RangeChips';
import { RecordingNote } from './RecordingNote';

const ROLES: Record<string, string> = { admin: 'Admin', staff: 'Staff', delivery: 'Rider' };
const roleLabel = (p: PersonActiveTime): string =>
  p.isOwner ? 'Owner' : p.role === null ? 'No longer in the team' : (ROLES[p.role] ?? p.role);

export function CompanyActiveTimePanel({ companyId }: { companyId: string }) {
  const [days, setDays] = useState<ActiveTimeRange>(30);
  const [personId, setPersonId] = useState<string | null>(null);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['activeTime', 'company', companyId, days],
    queryFn: () => getCompanyActiveTime(companyId, days),
    placeholderData: keepPreviousData,
  });

  // Gone from the list (a shorter range, a removed member): back to the team.
  const person = data?.people.find((p) => p.userId === personId) ?? null;
  const shown: ActiveDay[] = person
    ? (data?.series ?? []).map((s, i) => ({
        day: s.day,
        minutes: person.series[i] ?? 0,
        people: (person.series[i] ?? 0) > 0 ? 1 : 0,
      }))
    : (data?.series ?? []);
  const of = data ? measuredDays(data, data.registeredDay) : days;
  const who = person?.name ?? 'Everyone';
  const max = miniMax(data?.people ?? []);

  return (
    <Card className="p-lg" data-testid="company-active-time">
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div className="min-w-0">
          <h2 className="text-h4 text-text-primary">Active time</h2>
          <p className="text-body-sm text-text-secondary">Minutes of use per day, by person.</p>
        </div>
        <RangeChips value={days} onChange={setDays} />
      </div>

      {isLoading ? (
        <Skeleton className="mt-md h-56 w-full" />
      ) : !data ? (
        <div className="mt-md">
          <ErrorBanner error={error} fallback="Active time could not be loaded." onRetry={refetch} />
        </div>
      ) : (
        <div className="mt-md flex flex-col gap-md">
          {isError && (
            <ErrorBanner error={error} fallback="Active time could not be refreshed." onRetry={refetch} />
          )}
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <p className="text-body-md text-text-secondary" aria-live="polite">
              <span className="text-label-lg text-text-primary">{who}</span>
              {' · '}
              {formatMinutes(person ? person.minutes : data.minutes)} on{' '}
              {person ? person.activeDays : data.activeDays} of {of} {of === 1 ? 'day' : 'days'}
            </p>
            {person && (
              <Button variant="secondary" size="sm" onClick={() => setPersonId(null)}>
                Show everyone
              </Button>
            )}
          </div>

          <ActiveTimeChart
            series={shown}
            showPeople={!person}
            label={`${who}: active time per day, last ${days} days`}
          />
          <RecordingNote from={data.from} recordingSince={data.recordingSince} />

          <ul className="flex flex-col divide-y divide-border-light border-t border-border-light">
            {data.people.map((p) => {
              const selected = p.userId === person?.userId;
              return (
                <li key={p.userId}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setPersonId(selected ? null : p.userId)}
                    className={cn(
                      'flex w-full flex-wrap items-center gap-x-lg gap-y-xs px-xs py-sm text-left transition-colors hover:bg-surface-2',
                      selected && 'bg-primary-tint',
                    )}
                  >
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block truncate text-label-md text-text-primary">{p.name}</span>
                      <span className="block text-caption text-text-secondary">{roleLabel(p)}</span>
                    </span>
                    <MiniBars series={p.series} max={max} name={p.name} />
                    <span className="w-28 text-right">
                      <span className="block text-label-md text-text-primary tabular">
                        {formatMinutes(p.minutes)}
                      </span>
                      <span className="block text-caption text-text-tertiary">
                        {lastActiveLabel(p.lastActiveDay, data.to)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
