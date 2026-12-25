// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Trials
// ═══════════════════════════════════════════════════════
// Four queues, one per tab (in the URL, so the dashboard links straight in):
//   Starting soon  trial requests in their review window. Each starts by
//                  itself at the time shown; Start now, Hold for a person, or
//                  Reject. A note says when our checks saw something soft,
//                  such as several sign-ups from one network.
//   Held           trials held for a person — by a hard risk signal, by Hold,
//                  or because automatic approval is off. Approve or reject
//                  (optionally blocking future trials); matched claims
//   Active         running trials — days left, from a demo, auto/held
//   Ended          trials that ran out — data kept; extend or activate
// Applications for full access (at sign-up, or from a trial or plan) have a
// page of their own; the old ?view=approvals|activations links land there.
// Every decision goes through the server, which re-checks it.

import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { pollWhileOnline } from '@/app/queryClient';
import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, TablePager } from '@/components/ui/DataTable';
import { Textarea } from '@/components/ui/Field';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { CompanyLabelBadge } from '@/features/companies/CompanyLabelBadge';
import { useSettle } from '@/features/platform/invalidation';
import { asSentence, startsIn } from '@/models/launchAdmin';
import { holdTrial } from '@/networks/superAdmin/applicationsNetwork';
import {
  approveSubmission,
  getTrialCounts,
  listTrials,
  rejectSubmission,
  type TrialCounts,
  type TrialRow,
  type TrialView,
} from '@/networks/superAdmin/launchAdminNetwork';
import { formatDate, formatDateTime } from '@/utils/date';

type TabView = Exclude<TrialView, 'approvals' | 'activations'>;

const TABS: Array<{ view: TabView; label: string; count: keyof TrialCounts | null }> = [
  { view: 'starting', label: 'Starting soon', count: 'startingTrials' },
  { view: 'held', label: 'Held', count: 'heldTrials' },
  { view: 'active', label: 'Active', count: 'activeTrials' },
  { view: 'ended', label: 'Ended', count: null },
];
const isView = (v: string | null): v is TabView => TABS.some((t) => t.view === v);
const PAGE_SIZE = 20;

type Row = { row: { original: TrialRow } };
type Decision = { row: TrialRow; kind: 'start-now' | 'approve-held' | 'hold' | 'reject' };

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function TrialsPage() {
  const [params] = useSearchParams();
  const legacy = params.get('view');
  // Approval and activation requests are applications now.
  if (legacy === 'approvals' || legacy === 'activations') return <Navigate to="/applications" replace />;
  return <TrialQueues />;
}

function TrialQueues() {
  const [params, setParams] = useSearchParams();
  const { afterCompanyDecision } = useSettle();
  const view: TabView = isView(params.get('view')) ? (params.get('view') as TabView) : 'starting';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [block, setBlock] = useState(false);
  // Re-renders the "in N min" text between polls.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (view !== 'starting') return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [view]);

  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const t = setTimeout(() => setParams({ view, ...(next ? { q: next } : {}) }, { replace: true }), 300);
    return () => clearTimeout(t);
  }, [text, q, view, setParams]);

  const counts = useQuery({ queryKey: ['trials', 'counts'], queryFn: getTrialCounts });
  const list = useQuery({
    queryKey: ['trials', 'list', { view, page, q }],
    queryFn: () => listTrials({ view, page, limit: PAGE_SIZE, search: q || undefined }),
    // Trials in the window start by themselves; the list follows them out.
    refetchInterval: view === 'starting' ? pollWhileOnline(30_000) : false,
    // The last page stays on screen while the next loads, within one tab only.
    // Across tabs the buttons change meaning: a held trial's row under another
    // tab's columns offered the wrong action while that tab loaded.
    placeholderData: (previous, previousQuery) =>
      (previousQuery?.queryKey[2] as { view?: TrialView } | undefined)?.view === view
        ? keepPreviousData(previous)
        : undefined,
  });

  const close = () => {
    setDecision(null);
    setReason('');
    setBlock(false);
  };

  const decide = useMutation({
    mutationFn: async ({ d }: { d: Decision }) => {
      const id = d.row.submissionId;
      if (!id) throw new Error('This request has no submission to decide on.');
      if (d.kind === 'start-now' || d.kind === 'approve-held') return approveSubmission(id);
      if (d.kind === 'hold') return holdTrial(id, reason.trim() || undefined);
      return rejectSubmission(id, reason.trim(), block);
    },
    onSuccess: (_r, { d }) => {
      const done = { 'start-now': 'Trial started', 'approve-held': 'Trial started', hold: 'Held for review', reject: 'Rejected' }[d.kind];
      toast.success(done, { description: d.row.companyName });
      // afterCompanyDecision also moves ['trials'] and ['applications'].
      afterCompanyDecision(d.row.companyId);
      close();
    },
    onError: (e: Error) => toast.error('Could not record the decision', { description: e.message }),
  });

  // Table cells size to their content, so truncate needs a bound: without one a
  // long email takes the row's width and squeezes the note and the buttons.
  const owner = (r: TrialRow) => (
    <div className="min-w-0 max-w-[14rem]">
      <p className="truncate text-body-sm text-text-primary" title={r.ownerName ?? undefined}>
        {r.ownerName ?? '—'}
      </p>
      <p className="truncate text-caption text-text-secondary" title={[r.ownerEmail, r.phone].filter(Boolean).join(' · ') || undefined}>
        {r.ownerEmail ?? '—'}
        {r.phone ? ` · ${r.phone}` : ''}
      </p>
    </div>
  );

  // Starting soon carries the risk note under the name rather than in a column
  // of its own: most rows have none, and the row must fit a laptop screen with
  // its three buttons.
  const companyColumn = (withNote: boolean) => ({
    header: 'Company',
    id: 'company',
    cell: ({ row }: Row) => (
      <div className="min-w-0 max-w-[16rem]">
        <Link
          to={`/companies/${row.original.companyId}`}
          title={row.original.companyName}
          className="block truncate text-label-lg text-text-primary hover:text-primary hover:underline"
        >
          {row.original.companyName}
        </Link>
        <p className="flex flex-wrap gap-xxs text-caption text-text-secondary">
          {row.original.businessType ?? ''}
          {row.original.fromDemo && <StatusBadge status="active" label="From demo" />}
          <CompanyLabelBadge row={row.original} hideUnreviewed />
        </p>
        {withNote && row.original.holdReason && (
          <p className="mt-xxs text-caption text-text-primary">{asSentence(row.original.holdReason)}</p>
        )}
        {withNote && row.original.matchedClaims.length > 0 && (
          <p className="text-caption text-text-secondary">{row.original.matchedClaims.length} matching claim(s)</p>
        )}
      </div>
    ),
  });

  const rejectButton = (r: TrialRow) => (
    <Button size="sm" variant="secondary" onClick={() => setDecision({ row: r, kind: 'reject' })}>
      Reject
    </Button>
  );

  const columnsFor = (v: TabView) => {
    const base = [companyColumn(v === 'starting'), { header: 'Owner', id: 'owner', cell: ({ row }: Row) => owner(row.original) }];
    if (v === 'starting') {
      return [
        ...base,
        {
          header: 'Starts',
          id: 'starts',
          cell: ({ row }: Row) =>
            row.original.startsAt ? (
              <div className="whitespace-nowrap">
                <p className="text-body-sm text-text-primary">{timeOf(row.original.startsAt)}</p>
                <p className="text-caption text-text-secondary">{startsIn(row.original.startsAt, now)}</p>
              </div>
            ) : (
              '—'
            ),
        },
        {
          header: '',
          id: 'actions',
          cell: ({ row }: Row) => (
            <div className="flex justify-end gap-xs whitespace-nowrap">
              <Button size="sm" onClick={() => setDecision({ row: row.original, kind: 'start-now' })}>
                Start now
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setDecision({ row: row.original, kind: 'hold' })}>
                Hold
              </Button>
              {rejectButton(row.original)}
            </div>
          ),
        },
      ];
    }
    if (v === 'held') {
      return [
        ...base,
        { header: 'Requested', id: 'when', cell: ({ row }: Row) => (row.original.submittedAt ? formatDateTime(row.original.submittedAt) : '—') },
        {
          header: 'Why held',
          id: 'hold',
          cell: ({ row }: Row) => (
            <div className="min-w-40 max-w-card text-body-sm text-text-primary">
              {asSentence(row.original.holdReason) ?? 'Waiting for a person'}
              {row.original.matchedClaims.length > 0 && (
                <p className="text-caption text-text-secondary">{row.original.matchedClaims.length} matching claim(s)</p>
              )}
            </div>
          ),
        },
        {
          header: '',
          id: 'actions',
          cell: ({ row }: Row) => (
            <div className="flex justify-end gap-xs whitespace-nowrap">
              <Button size="sm" onClick={() => setDecision({ row: row.original, kind: 'approve-held' })}>
                Approve
              </Button>
              {rejectButton(row.original)}
            </div>
          ),
        },
      ];
    }
    return [
      ...base,
      { header: 'Started', id: 'started', cell: ({ row }: Row) => (row.original.startedAt ? formatDate(row.original.startedAt) : '—') },
      { header: 'Ends', id: 'ends', cell: ({ row }: Row) => (row.original.endsAt ? formatDate(row.original.endsAt) : '—') },
      {
        header: v === 'active' ? 'Days left' : 'Path',
        id: 'days',
        cell: ({ row }: Row) =>
          v === 'active' ? (
            <span className={row.original.daysLeft !== null && row.original.daysLeft <= 3 ? 'text-warning' : ''}>
              {row.original.daysLeft ?? '—'}
            </span>
          ) : row.original.autoApproved ? (
            'Automatic'
          ) : (
            'Reviewed'
          ),
      },
      {
        header: '',
        id: 'actions',
        cell: ({ row }: Row) => (
          <Button asChild size="sm" variant="secondary">
            <Link to={`/companies/${row.original.companyId}`}>{v === 'active' ? 'Extend / end' : 'Extend / activate'}</Link>
          </Button>
        ),
      },
    ];
  };

  const rows = list.data?.items ?? [];
  const pagination = list.data?.pagination;
  const name = decision?.row.companyName ?? '';
  const starting = decision?.kind === 'start-now' || decision?.kind === 'approve-held';

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title="Trials"
        description="Eligible trials start by themselves after a short review window, so you can hold or reject one first. Requests for full access are under Applications."
        actions={
          <Button asChild variant="secondary">
            <Link to="/applications">Applications</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap gap-xs" role="tablist" aria-label="Queues">
        {TABS.map((t) => {
          const n = t.count && counts.data ? counts.data[t.count] : null;
          return (
            <Chip key={t.view} active={view === t.view} onClick={() => setParams({ view: t.view })}>
              {t.label}
              {n !== null && n !== undefined ? ` (${n})` : ''}
            </Chip>
          );
        })}
      </div>

      {/* With nothing to show, the table itself says why; with rows, they may be stale. */}
      {list.isError && rows.length > 0 && <ErrorBanner error={list.error} fallback="The list could not be loaded." onRetry={() => list.refetch()} />}

      <DataTable
        columns={columnsFor(view) as never}
        data={rows}
        isLoading={list.isLoading}
        error={list.isError ? list.error : undefined}
        onRetry={() => list.refetch()}
        errorFallback="The list could not be loaded."
        toolbar={<SearchInput value={text} onValueChange={setText} placeholder="Company, owner, email or phone" aria-label="Search" size="sm" />}
        empty={
          <p className="p-lg text-body-sm text-text-tertiary">
            {view === 'starting' ? 'No trial is waiting to start. New ones appear here for a few minutes first.' : 'Nothing in this queue.'}
          </p>
        }
      />
      {pagination && pagination.pages > 1 && (
        <TablePager
          page={page}
          totalPages={pagination.pages}
          total={pagination.total}
          onPage={(p) => setParams({ view, ...(q ? { q } : {}), page: String(p) })}
        />
      )}

      <ConfirmDialog
        open={starting}
        onOpenChange={(o) => !o && close()}
        title={`Start ${name}'s trial now?`}
        description="The trial starts now for the full trial length, and the owner is emailed."
        confirmLabel={decision?.kind === 'start-now' ? 'Start now' : 'Approve'}
        busy={decide.isPending}
        onConfirm={() => decision && decide.mutate({ d: decision })}
      />

      <ConfirmDialog
        open={decision?.kind === 'hold'}
        onOpenChange={(o) => !o && close()}
        title={`Hold ${name}'s trial?`}
        description="It stops starting by itself and waits under Held for you to approve or reject. The owner is told it is being reviewed."
        confirmLabel="Hold"
        busy={decide.isPending}
        onConfirm={() => decision && decide.mutate({ d: decision })}
      >
        <Textarea label="Note for the team (optional)" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>

      <ConfirmDialog
        open={decision?.kind === 'reject'}
        onOpenChange={(o) => !o && close()}
        title={`Reject ${name}?`}
        description="The owner is emailed this reason."
        confirmLabel="Reject"
        destructive
        busy={decide.isPending}
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => decision && decide.mutate({ d: decision })}
      >
        <div className="flex flex-col gap-sm">
          <Textarea label="Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          <label className="flex items-start gap-sm text-body-sm text-text-primary">
            <input type="checkbox" className="mt-[3px]" checked={block} onChange={(e) => setBlock(e.target.checked)} />
            Block future trials for this email and phone (abuse)
          </label>
        </div>
      </ConfirmDialog>
    </div>
  );
}

export default TrialsPage;
