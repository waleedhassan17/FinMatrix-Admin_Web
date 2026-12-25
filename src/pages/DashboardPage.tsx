// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Dashboard
// ═══════════════════════════════════════════════════════
// Answers "what do I need to do?" first, then "where do things stand?".
//
//   1. New applications — businesses asking for full access, testers left
//      out, each opening the page with everything needed to decide it.
//   2. One strip of counts, each a link to that slice of the Companies list,
//      and one for trials, applications, real businesses, demos, migrations.
//   3. Who signed up most recently, with the owner to contact.
//
// While billing is off there are no payments to verify and no subscriptions to
// count, so the tiles that only ever said 0 are gone.

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { BILLING_DISABLED_BUILD } from '@/config/featureFlags';
import { CompanyLabelBadge } from '@/features/companies/CompanyLabelBadge';
import { cn } from '@/lib/cn';
import {
  companyStatusLabel,
  normalizeCompanyStatus,
  type PlatformStats,
} from '@/models/platform';
import { planAsked } from '@/models/launchAdmin';
import { getApplicationCounts, listApplications } from '@/networks/superAdmin/applicationsNetwork';
import { getCompanies, getPlatformStats } from '@/networks/superAdmin/platformNetwork';
import { getPlatformRevenue } from '@/networks/superAdmin/submissionNetwork';
import { getMigrationCounts, getTrialCounts, listDemoRequests } from '@/networks/superAdmin/launchAdminNetwork';
import { formatDate } from '@/utils/date';

/** How many waiting applications the dashboard lists before "View all". */
const QUEUE_PREVIEW = 5;

type Registration = PlatformStats['recentRegistrations'][number];

/** A count, or "—" when its query failed: a failed load is not a zero. */
const count = (n: number | undefined, loaded: boolean): string =>
  loaded ? (n ?? 0).toLocaleString('en-US') : '—';

export function DashboardPage() {
  const navigate = useNavigate();

  const stats = useQuery({
    queryKey: ['platform', 'stats'],
    queryFn: getPlatformStats,
  });

  // The queue: new applications, testers left out, newest first; the total
  // tells the reviewer how deep it goes.
  const queue = useQuery({
    queryKey: ['applications', 'list', { status: 'submitted', label: 'customers', q: '', page: 1, preview: true }],
    queryFn: () => listApplications({ status: 'submitted', label: 'customers', page: 1, limit: QUEUE_PREVIEW }),
  });
  const applications = useQuery({ queryKey: ['applications', 'counts'], queryFn: getApplicationCounts });
  // Only the total is read.
  const real = useQuery({
    queryKey: ['companies', 'list', { label: 'real', count: true }],
    queryFn: () => getCompanies({ page: 1, limit: 1, label: 'real' }),
  });

  // Only when payments are real: the revenue summary carries the count.
  // Launch tiles: trials, the review queues, demo bookings, migrations.
  const trials = useQuery({ queryKey: ['trials', 'counts'], queryFn: getTrialCounts });
  const demos = useQuery({
    queryKey: ['demos', 'list', { status: 'new', q: '', page: 1 }],
    queryFn: () => listDemoRequests({ status: 'new', page: 1, limit: 25 }),
  });
  const migrations = useQuery({ queryKey: ['migrations', 'counts'], queryFn: getMigrationCounts });

  const revenue = useQuery({
    queryKey: ['revenue', 'summary'],
    queryFn: getPlatformRevenue,
    enabled: !BILLING_DISABLED_BUILD,
  });

  const companies = stats.data?.companies;
  const waiting = queue.data?.items ?? [];
  const waitingTotal = queue.data?.pagination.total ?? 0;

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title="Dashboard"
        description="Decide applications for full access, and see who is really using FinMatrix."
      />

      {stats.isError && (
        <ErrorBanner
          error={stats.error}
          fallback="Could not load platform statistics."
          onRetry={stats.refetch}
        />
      )}

      {/* 1 ── The queue ───────────────────────────────────────────────── */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-md border-b border-border-light px-lg py-md">
          <div className="min-w-0">
            <h2 className="text-h4 text-text-primary">New applications</h2>
            <p className="text-body-sm text-text-secondary">
              {queue.isLoading
                ? 'Loading…'
                : !queue.data && queue.isError
                  ? 'The queue could not be checked.'
                  : waitingTotal > 0
                    ? `${waitingTotal} ${waitingTotal === 1 ? 'business is' : 'businesses are'} waiting for a decision. Testers are left out.`
                    : 'Nothing is waiting for a decision.'}
            </p>
          </div>
          {waitingTotal > 0 && (
            <Link
              to="/applications"
              className="inline-flex shrink-0 items-center gap-xxs text-label-md text-primary hover:underline"
            >
              {waitingTotal > QUEUE_PREVIEW ? `View all ${waitingTotal}` : 'Applications'}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          )}
        </div>

        {queue.isLoading ? (
          <div className="flex flex-col gap-sm p-lg">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : !queue.data && queue.isError ? (
          // Data wins: a refetch that fails keeps the queue on screen.
          <div className="p-lg">
            <ErrorBanner
              error={queue.error}
              fallback="Could not load the applications."
              onRetry={queue.refetch}
            />
          </div>
        ) : waiting.length === 0 ? (
          <div className="flex items-center gap-sm px-lg py-xl">
            <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden="true" />
            <p className="text-body-md text-text-secondary">
              All caught up. Applications from businesses appear here the moment they are sent.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border-light">
            {waiting.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/applications/${a.id}`)}
                  className="flex w-full min-w-0 flex-col gap-xxs px-lg py-md text-left hover:bg-surface-2 sm:flex-row sm:items-center sm:gap-lg"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-xs">
                      <span className="truncate text-label-lg text-text-primary">{a.companyName}</span>
                      <CompanyLabelBadge row={a} />
                    </span>
                    <span className="block truncate text-body-sm text-text-secondary">
                      {[a.stageLabel, planAsked(a.requestedPlan, a.requestedPlanLabel), a.sizeSummary].filter(Boolean).join(' · ')}
                    </span>
                    <span className="block truncate text-caption text-text-tertiary">
                      {[a.contactName ?? a.ownerName, a.contactPhone ?? a.ownerEmail].filter(Boolean).join(' · ') || '—'}
                    </span>
                  </span>
                  <span className="shrink-0 text-caption text-text-tertiary">Received {formatDate(a.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* 2 ── Where things stand ──────────────────────────────────────── */}
      <Card className="overflow-hidden">
        {/* Six cells fill 2, 3 or 6 columns exactly, so a 1px gap over the
            hairline colour draws every divider with no stray edge. */}
        <div className="grid grid-cols-2 gap-px bg-border-light sm:grid-cols-3 xl:grid-cols-6">
          <CountCell
            to="/companies"
            label="Companies"
            value={count(companies?.total, !!companies)}
            loading={stats.isLoading}
          />
          <CountCell
            to="/companies?filter=active"
            label="Active"
            value={count(companies?.active, !!companies)}
            tone="success"
            loading={stats.isLoading}
          />
          <CountCell
            to="/companies?filter=pending"
            label="Awaiting approval"
            value={count(companies?.pending, !!companies)}
            tone={companies?.pending ? 'warning' : 'default'}
            loading={stats.isLoading}
          />
          <CountCell
            to="/companies?filter=inactive"
            label="Suspended"
            value={count(companies?.suspended, !!companies)}
            loading={stats.isLoading}
          />
          <CountCell
            to="/companies?filter=rejected"
            label="Rejected"
            value={count(companies?.rejected, !!companies)}
            loading={stats.isLoading}
          />
          <CountCell
            to="/companies"
            label="New this week"
            value={count(companies?.recentWeek, !!companies)}
            loading={stats.isLoading}
          />
        </div>
        {!BILLING_DISABLED_BUILD && (
          <Link
            to="/payments"
            className="flex items-center justify-between gap-md px-lg py-sm text-body-sm text-text-secondary hover:bg-surface-2"
          >
            <span>
              Payments to verify:{' '}
              <span className="text-label-md text-text-primary">
                {count(revenue.data?.pendingSubmissions, !!revenue.data)}
              </span>
            </span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </Card>

      {/* 2b ── Trials, demos and migrations ────────────────────────────── */}
      <Card className="overflow-hidden" data-testid="launch-tiles">
        {/* Eight cells fill 2 or 4 columns exactly. */}
        <div className="grid grid-cols-2 gap-px bg-border-light lg:grid-cols-4">
          <CountCell
            to="/applications"
            label="New applications"
            value={count(applications.data?.submitted, !!applications.data)}
            tone={applications.data?.submitted ? 'warning' : 'default'}
            loading={applications.isLoading}
          />
          <CountCell
            to="/businesses"
            label="Real businesses"
            value={count(real.data?.total, !!real.data)}
            tone="success"
            loading={real.isLoading}
          />
          <CountCell
            to="/trials?view=starting"
            label="Trials starting soon"
            value={count(trials.data?.startingTrials, !!trials.data)}
            loading={trials.isLoading}
          />
          <CountCell
            to="/trials?view=held"
            label="Held trials"
            value={count(trials.data?.heldTrials, !!trials.data)}
            tone={trials.data?.heldTrials ? 'warning' : 'default'}
            loading={trials.isLoading}
          />
          <CountCell to="/trials?view=active" label="Active trials" value={count(trials.data?.activeTrials, !!trials.data)} loading={trials.isLoading} />
          <CountCell
            to="/trials?view=active"
            label="Trials ending in 7 days"
            value={count(trials.data?.trialsEndingIn7Days, !!trials.data)}
            tone={trials.data?.trialsEndingIn7Days ? 'warning' : 'default'}
            loading={trials.isLoading}
          />
          <CountCell
            to="/demo-requests?status=new"
            label="New demo requests"
            value={count(demos.data?.counts.new, !!demos.data)}
            tone={demos.data?.counts.new ? 'warning' : 'default'}
            loading={demos.isLoading}
          />
          <CountCell
            to="/migrations?filter=stuck"
            label="Migrations stuck"
            value={count(migrations.data?.stuck, !!migrations.data)}
            tone={migrations.data?.stuck ? 'warning' : 'default'}
            loading={migrations.isLoading}
          />
        </div>
      </Card>

      {/* 3 ── Recent sign-ups ─────────────────────────────────────────── */}
      <section className="flex flex-col gap-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-h4 text-text-primary">Recent sign-ups</h2>
          <Link to="/companies" className="text-label-md text-primary hover:underline">
            All companies
          </Link>
        </div>
        <DataTable<Registration>
          isLoading={stats.isLoading}
          data={stats.data?.recentRegistrations ?? []}
          onRowClick={(r) => navigate(`/companies/${r.id}`)}
          empty={
            <span className="text-body-sm text-text-tertiary">
              {stats.isError
                ? 'Shown once the statistics load.'
                : 'No companies have registered yet.'}
            </span>
          }
          columns={[
            {
              header: 'Company',
              accessorKey: 'name',
              cell: ({ row }) => (
                <div className="min-w-0">
                  <p className="truncate text-label-lg text-text-primary">{row.original.name}</p>
                  <p className="truncate text-body-sm text-text-secondary">
                    {row.original.industry ?? '—'}
                  </p>
                </div>
              ),
            },
            {
              header: 'Owner',
              id: 'owner',
              cell: ({ row }) => (
                <div className="min-w-0">
                  <p className="truncate text-body-sm text-text-primary">
                    {row.original.ownerName ?? '—'}
                  </p>
                  <p className="truncate text-body-sm text-text-secondary">
                    {row.original.ownerEmail ?? row.original.email ?? '—'}
                  </p>
                </div>
              ),
            },
            {
              header: 'Status',
              accessorKey: 'status',
              cell: ({ row }) => (
                <StatusBadge
                  status={normalizeCompanyStatus(row.original.status)}
                  label={companyStatusLabel(row.original.status, { suspendedAt: row.original.suspendedAt ?? null })}
                />
              ),
            },
            {
              header: 'Registered',
              accessorKey: 'createdAt',
              cell: ({ row }) => formatDate(row.original.createdAt),
            },
          ]}
        />
      </section>

    </div>
  );
}

/**
 * One count, and the list it is a count of. A number you can click through is
 * worth more than a tile you can only read.
 */
function CountCell({
  to,
  label,
  value,
  tone = 'default',
  loading,
}: {
  to: string;
  label: string;
  value: string;
  tone?: 'default' | 'success' | 'warning';
  loading?: boolean;
}): ReactNode {
  return (
    <Link
      to={to}
      className="group flex min-w-0 flex-col gap-xxs bg-surface px-lg py-md transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
    >
      <span className="truncate text-label-md text-text-secondary group-hover:text-primary">
        {label}
      </span>
      {loading ? (
        <Skeleton className="h-7 w-14" />
      ) : (
        <span
          className={cn(
            'text-h2 tabular',
            tone === 'success'
              ? 'text-success'
              : tone === 'warning'
                ? 'text-warning'
                : 'text-text-primary',
          )}
        >
          {value}
        </span>
      )}
    </Link>
  );
}

export default DashboardPage;
