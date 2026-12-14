// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Activity
// ═══════════════════════════════════════════════════════
// Who is really using FinMatrix, in minutes per day. "Active" on the Companies
// page means approved; this page is the one that says whether anybody came.
//
// One graph for the platform, one row per company, and the company's page for
// its people. Period, search, order and page are in the URL.

import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { DataTable, TablePager } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/SearchInput';
import { Skeleton } from '@/components/ui/Skeleton';
import { ActiveTimeChart } from '@/features/activeTime/ActiveTimeChart';
import { MiniBars } from '@/features/activeTime/MiniBars';
import { RangeChips } from '@/features/activeTime/RangeChips';
import { RecordingNote } from '@/features/activeTime/RecordingNote';
import {
  formatMinutes,
  lastActiveLabel,
  measuredDays,
  miniMax,
  parseRange,
  type CompanyActiveTimeRow,
} from '@/models/activeTime';
import { getActiveTimeOverview } from '@/networks/superAdmin/activeTimeNetwork';
import { formatDate } from '@/utils/date';

const PAGE_SIZE = 20;
type Row = { row: { original: CompanyActiveTimeRow } };

export function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const days = parseRange(params.get('days'));
  const sort = params.get('sort') === 'least' ? 'least' : 'most';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);

  const set = (key: string, value: string | null, replace = false) =>
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        if (value) out.set(key, value);
        else out.delete(key);
        if (key !== 'page') out.delete('page');
        return out;
      },
      { replace },
    );

  const [text, setText] = useState(q);
  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const t = setTimeout(() => set('q', next || null, true), 300);
    return () => clearTimeout(t);
    // `set` is rebuilt each render; text and q are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, q]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['activeTime', 'overview', { days, sort, q, page }],
    queryFn: () =>
      getActiveTimeOverview({ days, sort, search: q || undefined, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const rows = data?.items ?? [];
  const max = miniMax(rows);

  const columns = [
    {
      header: 'Company',
      accessorKey: 'companyName',
      cell: ({ row }: Row) => (
        <div className="min-w-0">
          <Link
            to={`/companies/${row.original.companyId}`}
            onClick={(e) => e.stopPropagation()}
            className="block truncate text-label-lg text-text-primary hover:text-primary hover:underline"
          >
            {row.original.companyName}
          </Link>
          <p className="truncate text-caption text-text-secondary">
            {[
              row.original.ownerName,
              row.original.trialEndsAt ? `Trial ends ${formatDate(row.original.trialEndsAt)}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || '—'}
          </p>
          {/* On a phone the figures are a swipe away: the two that matter, here. */}
          {data && (
            <p className="mt-xxs text-caption text-text-primary tabular sm:hidden">
              {formatMinutes(row.original.minutes)} · {lastActiveLabel(row.original.lastActiveDay, data.to)}
            </p>
          )}
        </div>
      ),
    },
    {
      header: days === 90 ? 'Per week' : 'Per day',
      id: 'bars',
      cell: ({ row }: Row) => (
        <MiniBars series={row.original.series} max={max} name={row.original.companyName} />
      ),
    },
    {
      header: 'Active time',
      accessorKey: 'minutes',
      meta: { align: 'right' },
      cell: ({ row }: Row) => (
        <span className="text-label-md">{formatMinutes(row.original.minutes)}</span>
      ),
    },
    {
      header: 'Active days',
      accessorKey: 'activeDays',
      meta: { align: 'right' },
      cell: ({ row }: Row) =>
        data ? `${row.original.activeDays} of ${measuredDays(data, row.original.registeredDay)}` : null,
    },
    {
      header: 'People',
      id: 'people',
      meta: { align: 'right' },
      cell: ({ row }: Row) => `${row.original.activePeople} of ${row.original.members}`,
    },
    {
      header: 'Last active',
      accessorKey: 'lastActiveDay',
      cell: ({ row }: Row) =>
        data ? (
          <span className={row.original.lastActiveDay ? 'whitespace-nowrap' : 'whitespace-nowrap text-text-tertiary'}>
            {lastActiveLabel(row.original.lastActiveDay, data.to)}
          </span>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title="Activity"
        description="How much time each company spends in FinMatrix. Minutes per day only, not what anyone does."
        actions={<RangeChips value={days} onChange={(r) => set('days', r === 30 ? null : String(r))} />}
      />

      {isError && data && (
        <ErrorBanner error={error} fallback="Activity could not be refreshed." onRetry={refetch} />
      )}

      {(isLoading || data) && (
        <Card className="p-lg">
          {!data ? (
            <Skeleton className="h-56 w-full" />
          ) : (
            <div className="flex flex-col gap-sm">
              <p className="text-body-md text-text-secondary">
                <span className="text-h3 text-text-primary tabular">
                  {formatMinutes(data.totals.minutes)}
                </span>{' '}
                by {data.totals.people} {data.totals.people === 1 ? 'person' : 'people'} in{' '}
                {data.totals.companies} of {data.totals.measured}{' '}
                {data.totals.measured === 1 ? 'company' : 'companies'}
              </p>
              <ActiveTimeChart
                series={data.series}
                label={`All companies: active time per day, last ${days} days`}
              />
              <RecordingNote from={data.from} recordingSince={data.recordingSince} />
            </div>
          )}
        </Card>
      )}

      <div>
        <DataTable<CompanyActiveTimeRow>
          isLoading={isLoading}
          data={rows}
          columns={columns as never}
          onRowClick={(r) => navigate(`/companies/${r.companyId}`)}
          error={isError ? error : undefined}
          onRetry={() => refetch()}
          errorFallback="Activity could not be loaded."
          empty={
            <span className="text-body-sm text-text-tertiary">
              {q ? `No company matches “${q}”.` : 'No approved companies yet.'}
            </span>
          }
          toolbar={
            <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border-light p-md">
              <SearchInput
                value={text}
                onValueChange={setText}
                placeholder="Search by company or owner"
                aria-label="Search companies"
                aria-busy={isFetching}
                containerClassName="w-full max-w-[28rem]"
              />
              <div className="flex gap-xs" role="group" aria-label="Order">
                <Chip size="sm" active={sort === 'most'} onClick={() => set('sort', null)}>
                  Most active
                </Chip>
                <Chip size="sm" active={sort === 'least'} onClick={() => set('sort', 'least')}>
                  Least active
                </Chip>
              </div>
            </div>
          }
        />
        {data && (
          <TablePager
            page={page}
            totalPages={data.pagination.pages}
            total={data.pagination.total}
            onPage={(p) => set('page', p > 1 ? String(p) : null)}
          />
        )}
      </div>
      <p className="text-caption text-text-tertiary">
        An estimate: time between two actions counts when they are at most 5 minutes apart. Screens left open do not
        count. Demo and suspended companies are not shown.
      </p>
    </div>
  );
}

export default ActivityPage;
