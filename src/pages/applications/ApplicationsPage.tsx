// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Applications for full access
// ═══════════════════════════════════════════════════════
// Businesses asking to be switched on with no payment gateway: at sign-up, or
// during or after a free trial or a plan. Each carries what the business told
// us (size, volume, current system, who to call), so the team can tell a real
// business from a tester at a glance and call the right person.
//
// Testers are left out unless chosen, so a queue full of test sign-ups never
// hides the one real request. Status, label, search and page live in the URL.

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Chip } from '@/components/ui/Chip';
import { DataTable, TablePager } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/SearchInput';
import { CompanyLabelBadge } from '@/features/companies/CompanyLabelBadge';
import {
  getApplicationCounts,
  listApplications,
  type ApplicationCounts,
  type ApplicationLabelFilter,
  type ApplicationRow,
  type ApplicationStatus,
} from '@/networks/superAdmin/applicationsNetwork';
import { planAsked } from '@/models/launchAdmin';
import { formatDateTime } from '@/utils/date';

const PAGE_SIZE = 20;

const STATUS_TABS: Array<{ value: ApplicationStatus; label: string; count: keyof ApplicationCounts }> = [
  { value: 'submitted', label: 'New', count: 'submitted' },
  { value: 'approved', label: 'Approved', count: 'approved' },
  { value: 'rejected', label: 'Rejected', count: 'rejected' },
];

const LABEL_CHIPS: Array<{ value: ApplicationLabelFilter; label: string; count?: keyof ApplicationCounts }> = [
  { value: 'customers', label: 'All businesses' },
  { value: 'real', label: 'Real businesses', count: 'submittedReal' },
  { value: 'unreviewed', label: 'Not reviewed', count: 'submittedUnreviewed' },
  { value: 'tester', label: 'Testers', count: 'submittedTesters' },
];

const isStatus = (v: string | null): v is ApplicationStatus => STATUS_TABS.some((t) => t.value === v);
const isLabel = (v: string | null): v is ApplicationLabelFilter =>
  v === 'all' || LABEL_CHIPS.some((c) => c.value === v);

type Row = { row: { original: ApplicationRow } };

export function ApplicationsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const status: ApplicationStatus = isStatus(params.get('status')) ? (params.get('status') as ApplicationStatus) : 'submitted';
  const label: ApplicationLabelFilter = isLabel(params.get('label')) ? (params.get('label') as ApplicationLabelFilter) : 'customers';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);

  // Every change but the pager goes back to page 1.
  const go = (next: { status?: ApplicationStatus; label?: ApplicationLabelFilter; page?: number }) => {
    const s = next.status ?? status;
    const l = next.label ?? label;
    const out: Record<string, string> = {};
    if (s !== 'submitted') out.status = s;
    if (l !== 'customers') out.label = l;
    if (q) out.q = q;
    if (next.page && next.page > 1) out.page = String(next.page);
    setParams(out);
  };

  // The field updates on every keystroke; the URL (and the request) follows
  // once typing pauses, back on page 1.
  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const t = setTimeout(
      () =>
        setParams(
          (prev) => {
            const out = new URLSearchParams(prev);
            if (next) out.set('q', next);
            else out.delete('q');
            out.delete('page');
            return out;
          },
          { replace: true },
        ),
      300,
    );
    return () => clearTimeout(t);
  }, [text, q, setParams]);

  const counts = useQuery({ queryKey: ['applications', 'counts'], queryFn: getApplicationCounts });
  const list = useQuery({
    queryKey: ['applications', 'list', { status, label, q, page }],
    queryFn: () => listApplications({ status, label, page, limit: PAGE_SIZE, search: q || undefined }),
    placeholderData: keepPreviousData,
  });

  const columns = [
    {
      header: 'Business',
      id: 'business',
      cell: ({ row }: Row) => {
        const a = row.original;
        return (
          <div className="min-w-0">
            <Link
              to={`/applications/${a.id}`}
              onClick={(e) => e.stopPropagation()}
              className="block truncate text-label-lg text-text-primary hover:text-primary hover:underline"
            >
              {a.companyName}
            </Link>
            <div className="flex flex-wrap items-center gap-xxs">
              <CompanyLabelBadge row={a} />
              {a.businessName && a.businessName !== a.companyName && (
                <span className="truncate text-caption text-text-secondary">{a.businessName}</span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      header: 'Applied',
      id: 'stage',
      cell: ({ row }: Row) => (
        <div className="min-w-0">
          <p className="text-body-sm text-text-primary">{row.original.stageLabel}</p>
          {!row.original.detailsGiven && <p className="text-caption text-text-tertiary">Details not given</p>}
        </div>
      ),
    },
    {
      header: 'Plan asked for',
      id: 'plan',
      cell: ({ row }: Row) => planAsked(row.original.requestedPlan, row.original.requestedPlanLabel) ?? '—',
    },
    {
      header: 'Size and volume',
      id: 'size',
      cell: ({ row }: Row) => (
        <div className="min-w-0 max-w-card">
          <p className="truncate text-body-sm text-text-primary">{row.original.sizeSummary ?? '—'}</p>
          {row.original.volumeSummary && (
            <p className="truncate text-caption text-text-secondary">{row.original.volumeSummary}</p>
          )}
        </div>
      ),
    },
    {
      header: 'Contact',
      id: 'contact',
      cell: ({ row }: Row) => (
        <div className="min-w-0">
          <p className="truncate text-body-sm text-text-primary">{row.original.contactName ?? row.original.ownerName ?? '—'}</p>
          <p className="truncate text-caption text-text-secondary">{row.original.contactPhone ?? row.original.ownerEmail ?? '—'}</p>
        </div>
      ),
    },
    {
      header: status === 'submitted' ? 'Received' : 'Decided',
      id: 'when',
      cell: ({ row }: Row) =>
        formatDateTime((status === 'submitted' ? row.original.createdAt : row.original.decidedAt) ?? row.original.createdAt),
    },
  ];

  const rows = list.data?.items ?? [];
  const pagination = list.data?.pagination;
  const emptyText = q
    ? `No application matches “${q}”.`
    : status === 'submitted'
      ? label === 'tester'
        ? 'No tester is waiting.'
        : 'No business is waiting for a decision.'
      : `No ${status} applications here yet.`;

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title="Applications"
        description="Businesses asking for full access, at sign-up or during or after a free trial. Testers are left out unless you choose them."
      />

      <div className="flex flex-wrap gap-xs" role="tablist" aria-label="Status">
        {STATUS_TABS.map((t) => {
          const n = counts.data?.[t.count];
          return (
            <Chip key={t.value} active={status === t.value} onClick={() => go({ status: t.value })}>
              {t.label}
              {n !== undefined ? ` (${n})` : ''}
            </Chip>
          );
        })}
      </div>

      {list.isError && rows.length > 0 && (
        <ErrorBanner error={list.error} fallback="The applications could not be loaded." onRetry={() => list.refetch()} />
      )}

      <div>
        <DataTable<ApplicationRow>
          columns={columns as never}
          data={rows}
          isLoading={list.isLoading}
          onRowClick={(a) => navigate(`/applications/${a.id}`)}
          error={list.isError ? list.error : undefined}
          onRetry={() => list.refetch()}
          errorFallback="The applications could not be loaded."
          empty={<p className="p-lg text-body-sm text-text-tertiary">{emptyText}</p>}
          toolbar={
            <div className="flex flex-col gap-sm border-b border-border-light p-md">
              <SearchInput
                value={text}
                onValueChange={setText}
                placeholder="Business, contact, phone or owner email"
                aria-label="Search applications"
                containerClassName="max-w-[28rem]"
              />
              <div className="flex flex-wrap items-center gap-xs" role="group" aria-label="Label">
                {LABEL_CHIPS.map((c) => {
                  const n = status === 'submitted' && c.count ? counts.data?.[c.count] : undefined;
                  return (
                    <Chip key={c.value} size="sm" active={label === c.value} onClick={() => go({ label: c.value })}>
                      {c.label}
                      {n !== undefined ? ` (${n})` : ''}
                    </Chip>
                  );
                })}
              </div>
            </div>
          }
        />
        {pagination && pagination.pages > 1 && (
          <TablePager page={page} totalPages={pagination.pages} total={pagination.total} onPage={(p) => go({ page: p })} />
        )}
      </div>
    </div>
  );
}

export default ApplicationsPage;
