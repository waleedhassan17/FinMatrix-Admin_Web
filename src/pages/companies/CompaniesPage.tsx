// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Company management
// ═══════════════════════════════════════════════════════
// The app pages this list by infinite scroll. A browser gets a table and a
// pager instead: a reviewer working a queue wants to know how many are left and
// to come back to page 3, neither of which a scroll position gives them.
//
// Filter, search and page all live in the URL, so /companies?filter=pending is
// a link the dashboard can point at and a reviewer can bookmark.
//
// Labels: every company is a real business, a tester (from the testing
// phase) or not reviewed yet. Tick rows, then mark them in one go; the same
// page, fixed to real businesses, is the "Real businesses" section.

import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Textarea } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { DataTable, TablePager } from '@/components/ui/DataTable';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { BILLING_DISABLED_BUILD } from '@/config/featureFlags';
import { DeletionBadge } from '@/features/accounts/deletion';
import { CompanyActions } from '@/features/companies/CompanyActions';
import { CompanyLabelBadge } from '@/features/companies/CompanyLabelBadge';
import { useCompanyDecision } from '@/features/companies/useCompanyDecision';
import { useSettle } from '@/features/platform/invalidation';
import {
  COMPANY_LABEL_TEXT,
  isCompanyLabel,
  labelConfirmText,
  labelOf,
  type CompanyLabel,
} from '@/models/companyLabel';
import {
  COMPANY_FILTERS,
  companyStatusLabel,
  isCompanyFilter,
  isTrialFilter,
  normalizeCompanyStatus,
  statusParamFor,
  TRIAL_FILTERS,
  trialParamFor,
  type CompanyFilter,
  type CompanyListItem,
  type TrialFilter,
} from '@/models/platform';
import { bulkDeleteAllowed } from '@/models/launchAdmin';
import { setCompanyLabels } from '@/networks/superAdmin/applicationsNetwork';
import { bulkCompanies } from '@/networks/superAdmin/launchAdminNetwork';
import { getCompanies } from '@/networks/superAdmin/platformNetwork';
import { formatDate } from '@/utils/date';

const PAGE_SIZE = 20;
/** Long enough that typing a name is one request, not one per letter. */
const SEARCH_DEBOUNCE_MS = 300;

type Row = { row: { original: CompanyListItem } };

/** The label chips, most useful first. "All" is no filter. */
const LABEL_FILTERS: Array<{ value: CompanyLabel | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'real', label: 'Real businesses' },
  { value: 'unreviewed', label: 'Not reviewed' },
  { value: 'tester', label: 'Testers' },
];

export interface CompaniesPageProps {
  /** Fixes the label filter: the "Real businesses" section is this page with 'real'. */
  fixedLabel?: CompanyLabel;
}

export function CompaniesPage({ fixedLabel }: CompaniesPageProps = {}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { request, dialogs } = useCompanyDecision();
  const { afterLabelChange } = useSettle();

  const raw = params.get('filter');
  const filter: CompanyFilter = isCompanyFilter(raw) ? raw : 'all';
  const rawTrial = params.get('trial');
  const trial: TrialFilter =
    !BILLING_DISABLED_BUILD && isTrialFilter(rawTrial) ? rawTrial : 'all';
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  // Real business / not reviewed / tester. `?demo=only` is an older bookmark
  // for the testers.
  const rawLabel = params.get('label');
  const label: CompanyLabel | 'all' =
    fixedLabel ?? (isCompanyLabel(rawLabel) ? rawLabel : params.get('demo') === 'only' ? 'tester' : 'all');
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Record<string, CompanyListItem>>({});
  const [bulk, setBulk] = useState<'suspend' | 'delete' | null>(null);
  const [marking, setMarking] = useState<CompanyLabel | null>(null);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkTyped, setBulkTyped] = useState('');

  // Every change resets to page 1: page 3 of "all" is rarely page 3 of a
  // search, and landing on an empty page reads as "nothing here".
  const setQuery = (next: { filter?: CompanyFilter; trial?: TrialFilter; page?: number }) => {
    const f = next.filter ?? filter;
    const t = next.trial ?? trial;
    const out: Record<string, string> = {};
    if (f !== 'all') out.filter = f;
    if (t !== 'all') out.trial = t;
    if (q) out.q = q;
    if (label !== 'all' && !fixedLabel) out.label = label;
    if (next.page && next.page > 1) out.page = String(next.page);
    setParams(out);
  };
  const setLabel = (l: CompanyLabel | 'all') => {
    const out = new URLSearchParams(params);
    out.delete('demo');
    if (l === 'all') out.delete('label');
    else out.set('label', l);
    out.delete('page');
    setParams(out);
    setSelected({});
  };

  // The field updates on every keystroke; the URL (and the request) follows
  // once typing pauses.
  const [text, setText] = useState(q);
  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const t = setTimeout(() => {
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          if (next) out.set('q', next);
          else out.delete('q');
          out.delete('page');
          return out;
        },
        { replace: true },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text, q, setParams]);

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['companies', 'list', { filter, trial, q, page, label }],
    queryFn: () =>
      getCompanies({
        page,
        limit: PAGE_SIZE,
        status: statusParamFor(filter),
        isTrial: trialParamFor(trial),
        search: q || undefined,
        label: label === 'all' ? undefined : label,
      }),
    // Keeps the current page on screen while the next one loads, so the table
    // does not collapse to a skeleton on every pager click.
    placeholderData: keepPreviousData,
  });

  const rows = data?.data ?? [];
  const total = data?.total ?? 0;
  // From the server's pagination block rather than recomputed, so a short page
  // or a changed server-side limit cannot drift the pager.
  const totalPages = data?.pages ?? Math.max(1, Math.ceil(total / PAGE_SIZE));

  const selectedRows = Object.values(selected);
  const toggle = (c: CompanyListItem) =>
    setSelected((prev) => {
      const next = { ...prev };
      if (next[c.id]) delete next[c.id];
      else next[c.id] = c;
      return next;
    });
  // The header box ticks or clears this page; a selection made on other pages
  // stays, so a reviewer can work through several pages before acting.
  const pageSelected = rows.length > 0 && rows.every((c) => selected[c.id]);
  const togglePage = () =>
    setSelected((prev) => {
      const next = { ...prev };
      for (const c of rows) {
        if (pageSelected) delete next[c.id];
        else next[c.id] = c;
      }
      return next;
    });

  const runLabel = useMutation({
    mutationFn: (l: CompanyLabel) => setCompanyLabels(selectedRows.map((c) => c.id), l),
    onSuccess: (r) => {
      const n = r.updated + r.unchanged;
      toast.success(`${n} ${n === 1 ? 'company' : 'companies'} marked as ${r.labelText.toLowerCase()}`);
      afterLabelChange();
      setSelected({});
      setMarking(null);
    },
    onError: (e: Error) => toast.error('Could not change the label', { description: e.message }),
  });

  const runBulk = useMutation({
    mutationFn: () =>
      bulkCompanies({ action: bulk!, ids: selectedRows.map((c) => c.id), reason: bulkReason.trim() }),
    onSuccess: () => {
      toast.success(bulk === 'delete' ? `Deleting ${selectedRows.length} companies` : `${selectedRows.length} companies suspended`);
      void queryClient.invalidateQueries({ queryKey: ['companies'] });
      void queryClient.invalidateQueries({ queryKey: ['platform'] });
      setSelected({});
      setBulk(null);
      setBulkReason('');
      setBulkTyped('');
    },
    onError: (e: Error) => toast.error('The bulk action failed', { description: e.message }),
  });

  const columns = [
    {
      header: () => (
        <input
          type="checkbox"
          aria-label="Select this page"
          checked={pageSelected}
          disabled={rows.length === 0}
          onChange={togglePage}
        />
      ),
      id: 'select',
      cell: ({ row }: Row) => (
        <input
          type="checkbox"
          aria-label={`Select ${row.original.name}`}
          checked={!!selected[row.original.id]}
          onClick={(e) => e.stopPropagation()}
          onChange={() => toggle(row.original)}
        />
      ),
    },
    {
      header: 'Company',
      accessorKey: 'name',
      cell: ({ row }: Row) => (
        <div className="min-w-0">
          <Link
            to={`/companies/${row.original.id}`}
            onClick={(e) => e.stopPropagation()}
            className="block truncate text-label-lg text-text-primary hover:text-primary hover:underline"
          >
            {row.original.name}
          </Link>
          <CompanyLabelBadge row={row.original} hideUnreviewed />
          <p className="truncate text-body-sm text-text-secondary">
            {row.original.industry || row.original.phone || '—'}
          </p>
        </div>
      ),
    },
    {
      // Who to call about it. The company's own email is often blank; the
      // owner's is the one every approval email goes to.
      header: 'Owner',
      id: 'owner',
      cell: ({ row }: Row) => {
        const c = row.original;
        return (
          <div className="min-w-0">
            <p className="truncate text-body-sm text-text-primary">
              {c.ownerName ?? '—'}
            </p>
            <p className="truncate text-body-sm text-text-secondary">
              {c.ownerEmail ?? c.email ?? '—'}
            </p>
          </div>
        );
      },
    },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: ({ row }: Row) => (
        <div className="flex flex-col items-start gap-xxs">
          <StatusBadge
            status={normalizeCompanyStatus(row.original.status)}
            label={companyStatusLabel(row.original.status, row.original)}
          />
          <DeletionBadge deletion={row.original.deletion} />
          {row.original.rejectionReason && (
            <span className="text-caption text-text-tertiary">
              {row.original.rejectionReason}
            </span>
          )}
        </div>
      ),
    },
    // BILLING-DISABLED BUILD: nothing is sold, so every row read "—" here.
    ...(BILLING_DISABLED_BUILD
      ? []
      : [
          {
            header: 'Plan',
            accessorKey: 'planName',
            cell: ({ row }: Row) => (
              <div className="flex flex-col items-start gap-xxs">
                <span>{row.original.planName ?? '—'}</span>
                {row.original.isTrial && (
                  <span className="rounded-full bg-warning-lighter px-xs text-caption text-warning">
                    {row.original.trialConvertedAt ? 'Converted' : 'On trial'}
                  </span>
                )}
              </div>
            ),
          },
        ]),
    {
      header: 'Team',
      accessorKey: 'memberCount',
      meta: { align: 'right' },
      cell: ({ row }: Row) => row.original.memberCount ?? 0,
    },
    {
      header: 'Registered',
      accessorKey: 'createdAt',
      cell: ({ row }: Row) => formatDate(row.original.createdAt),
    },
    {
      header: '',
      id: 'actions',
      meta: { align: 'right' },
      cell: ({ row }: Row) => <CompanyActions company={row.original} onRequest={request} />,
    },
  ];

  const emptyText = q
    ? `No company matches “${q}”.`
    : fixedLabel === 'real' && filter === 'all'
      ? 'No company is marked as a real business yet. Mark them under Companies or on an application.'
      : label !== 'all' && filter === 'all'
        ? `No company is marked “${COMPANY_LABEL_TEXT[label].toLowerCase()}”.`
        : filter === 'all'
          ? 'No companies have registered yet.'
          : `No companies are ${COMPANY_FILTERS.find((f) => f.value === filter)?.label.toLowerCase()}.`;
  const filtered = q || filter !== 'all' || (label !== 'all' && !fixedLabel);
  const allowDelete = bulkDeleteAllowed(selectedRows);
  // Labels the selection could still move to: offering "Mark as tester" for a
  // selection of testers only would be a button that does nothing.
  const canMark = (l: CompanyLabel) => selectedRows.some((c) => labelOf(c) !== l);
  const markText = marking ? labelConfirmText(marking, selectedRows.length) : null;

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title={fixedLabel === 'real' ? 'Real businesses' : 'Companies'}
        description={
          fixedLabel === 'real'
            ? 'The businesses you have marked as really using FinMatrix, apart from the testers.'
            : 'Find a company, then approve, activate or deactivate it. Tick companies to mark them as real businesses or testers.'
        }
        meta={[total > 0 ? `${total} ${filtered ? 'matching' : 'total'}` : null]}
      />

      {/* With nothing to show, the table itself says why; with rows, they may be stale. */}
      {isError && rows.length > 0 && (
        <ErrorBanner error={error} fallback="Could not load companies." onRetry={refetch} />
      )}

      <div>
        <DataTable<CompanyListItem>
          isLoading={isLoading}
          data={rows}
          columns={columns as never}
          onRowClick={(c: CompanyListItem) => navigate(`/companies/${c.id}`)}
          empty={<span className="text-body-sm text-text-tertiary">{emptyText}</span>}
          error={isError ? error : undefined}
          onRetry={() => refetch()}
          errorFallback="Could not load companies."
          toolbar={
            <div className="flex flex-col gap-sm border-b border-border-light p-md">
              <SearchInput
                value={text}
                onValueChange={setText}
                placeholder="Search by company, owner or email"
                aria-label="Search companies"
                aria-busy={isFetching}
                containerClassName="max-w-[28rem]"
              />
              <div className="flex flex-wrap items-center gap-sm">
                {COMPANY_FILTERS.map((f) => (
                  <Chip
                    key={f.value}
                    active={filter === f.value}
                    onClick={() => setQuery({ filter: f.value })}
                  >
                    {f.label}
                  </Chip>
                ))}
              </div>
              {!fixedLabel && (
                <div className="flex flex-wrap items-center gap-xs" role="group" aria-label="Label">
                  <span className="text-label-sm text-text-tertiary">Label</span>
                  {LABEL_FILTERS.map((f) => (
                    <Chip key={f.value} size="sm" active={label === f.value} onClick={() => setLabel(f.value)}>
                      {f.label}
                    </Chip>
                  ))}
                </div>
              )}
              {selectedRows.length > 0 && (
                <div className="flex flex-wrap items-center gap-sm rounded-md bg-background-alt p-sm" data-testid="bulk-bar">
                  <span className="text-label-md text-text-primary">{selectedRows.length} selected</span>
                  {canMark('real') && (
                    <Button size="sm" onClick={() => setMarking('real')}>
                      Mark as real business
                    </Button>
                  )}
                  {canMark('tester') && (
                    <Button size="sm" variant="secondary" onClick={() => setMarking('tester')}>
                      Mark as tester
                    </Button>
                  )}
                  {canMark('unreviewed') && (
                    <Button size="sm" variant="secondary" onClick={() => setMarking('unreviewed')}>
                      Clear label
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => setBulk('suspend')}>
                    Suspend selected
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={!allowDelete}
                    title={allowDelete ? undefined : 'Only testers can be deleted in bulk'}
                    onClick={() => setBulk('delete')}
                  >
                    Delete selected
                  </Button>
                  {!allowDelete && (
                    <span className="text-caption text-text-secondary">Bulk delete is only for testers.</span>
                  )}
                  <Button size="sm" variant="text" onClick={() => setSelected({})}>
                    Clear selection
                  </Button>
                </div>
              )}
              {!BILLING_DISABLED_BUILD && (
                <div className="flex flex-wrap items-center gap-xs">
                  <span className="text-label-sm text-text-tertiary">Trial</span>
                  {TRIAL_FILTERS.map((f) => (
                    <Chip
                      key={f.value}
                      size="sm"
                      active={trial === f.value}
                      onClick={() => setQuery({ trial: f.value })}
                    >
                      {f.label}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          }
        />
        <TablePager
          page={page}
          totalPages={totalPages}
          total={total}
          onPage={(next) => setQuery({ page: next })}
        />
      </div>

      <ConfirmDialog
        open={bulk !== null}
        onOpenChange={(o) => {
          if (!o) {
            setBulk(null);
            setBulkReason('');
            setBulkTyped('');
          }
        }}
        title={bulk === 'delete' ? `Delete ${selectedRows.length} tester companies?` : `Suspend ${selectedRows.length} companies?`}
        description={
          bulk === 'delete'
            ? 'Permanent. Each is suspended, purged and recorded in Deleted accounts.'
            : 'Every member is signed out at once. Nothing is deleted.'
        }
        confirmLabel={bulk === 'delete' ? 'Delete permanently' : 'Suspend'}
        destructive
        busy={runBulk.isPending}
        confirmDisabled={
          bulkReason.trim().length < 3 || (bulk === 'delete' && bulkTyped.trim() !== `DELETE ${selectedRows.length}`)
        }
        onConfirm={() => runBulk.mutate()}
      >
        <div className="flex flex-col gap-sm">
          <Textarea label="Reason (audited)" rows={2} value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} />
          {bulk === 'delete' && (
            <Input
              label={`Type DELETE ${selectedRows.length} to confirm`}
              value={bulkTyped}
              onChange={(e) => setBulkTyped(e.target.value)}
              autoComplete="off"
            />
          )}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={marking !== null}
        onOpenChange={(o) => !o && setMarking(null)}
        title={markText?.title ?? ''}
        description={markText?.description}
        confirmLabel={marking === 'unreviewed' ? 'Clear label' : `Mark as ${marking ? COMPANY_LABEL_TEXT[marking].toLowerCase() : ''}`}
        busy={runLabel.isPending}
        onConfirm={() => marking && runLabel.mutate(marking)}
      />

      {dialogs}
    </div>
  );
}

/** The /companies route: every company. (Lazy routes take no props.) */
export default function CompaniesRoute() {
  return <CompaniesPage />;
}
