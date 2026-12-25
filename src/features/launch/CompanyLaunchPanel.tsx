// ═══════════════════════════════════════════════════════
// FinMatrix Admin — a company's plan, trial and account controls
// ═══════════════════════════════════════════════════════
// On the company detail page:
//   Plan & trial   plan, end date, trial state; extend (1–30 days), end early,
//                  grant a trial — each with a reason, all audited server-side
//   Account label  real business, not reviewed or tester (testers may be
//                  deleted in bulk; real businesses never are)
//   Trial claims   every claim on this company or its owner
//   Applications   its applications for full access, each opening its page
//   Danger zone    delete the company: a preview of what goes, a reason, the
//                  "allow a new free trial" choice, and the name typed exactly.
//                  A real company is locked at once and deleted after the
//                  grace period (30 days), restorable until then; a tester is
//                  deleted at once. Either way a final backup is kept 30 days
//                  when real books exist, and an audit entry is recorded.
//                  Hidden while a deletion is waiting or running: the notice
//                  above the page offers Restore instead.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { whileOnline } from '@/app/queryClient';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { Textarea } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { CompanyLabelControl } from '@/features/companies/CompanyLabelControl';
import { useSettle } from '@/features/platform/invalidation';
import { confirmationMatches, planAsked } from '@/models/launchAdmin';
import { deletionHoldsAccount, type CompanyDetail } from '@/models/platform';
import {
  deleteCompany,
  endTrial,
  extendTrial,
  getDeletionJob,
  getDeletionPreview,
  getTrialClaims,
  grantTrial,
  type DeletionJob,
} from '@/networks/superAdmin/launchAdminNetwork';
import { getCompanyApplications } from '@/networks/superAdmin/applicationsNetwork';
import { formatDate } from '@/utils/date';
import { ErrorBanner } from '@/components/layout/PageState';

type TrialAction = 'extend' | 'end' | 'grant';

export function CompanyLaunchPanel({ company }: { company: CompanyDetail }) {
  const { afterCompanyDecision } = useSettle();
  const queryClient = useQueryClient();
  const [trialAction, setTrialAction] = useState<TrialAction | null>(null);
  const [days, setDays] = useState('7');
  const [reason, setReason] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Read once per mount: whether the trial is still running right now.
  const [now] = useState(() => Date.now());
  const trialRunning =
    company.isTrial &&
    !company.trialConvertedAt &&
    !!company.subscriptionExpiryDate &&
    new Date(company.subscriptionExpiryDate).getTime() > now;
  const trialEnded = company.isTrial && !company.trialConvertedAt && !trialRunning;

  const claims = useQuery({
    queryKey: ['companies', 'detail', company.id, 'claims'],
    queryFn: () => getTrialClaims(company.id),
  });

  const act = useMutation({
    mutationFn: () => {
      const r = reason.trim();
      if (trialAction === 'extend') return extendTrial(company.id, Number(days), r);
      if (trialAction === 'end') return endTrial(company.id, r);
      return grantTrial(company.id, r);
    },
    onSuccess: () => {
      toast.success(
        trialAction === 'extend' ? `Trial extended by ${days} days` : trialAction === 'end' ? 'Trial ended' : 'Trial granted',
        { description: company.name },
      );
      afterCompanyDecision(company.id);
      void queryClient.invalidateQueries({ queryKey: ['trials'] });
      setTrialAction(null);
      setReason('');
    },
    onError: (e: Error) => toast.error('Could not update the trial', { description: e.message }),
  });

  // Under ['applications'] so a decision anywhere (afterCompanyDecision,
  // afterSubmissionDecision) refreshes it.
  const applications = useQuery({
    queryKey: ['applications', 'company', company.id],
    queryFn: () => getCompanyApplications(company.id),
  });

  const daysNum = Number(days);
  const canSubmit =
    reason.trim().length >= 3 && (trialAction !== 'extend' || (Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 30));

  return (
    <>
      <div className="grid gap-lg lg:grid-cols-3">
        <Card className="p-lg lg:col-span-2" data-testid="plan-trial-card">
          <h2 className="mb-md text-h4 text-text-primary">Plan &amp; trial</h2>
          <dl className="grid gap-sm sm:grid-cols-2">
            <div>
              <dt className="text-label-sm text-text-secondary">Plan</dt>
              <dd className="text-body-md text-text-primary">{company.subscriptionPlanLabel ?? company.subscriptionPlan ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-label-sm text-text-secondary">Ends</dt>
              <dd className="text-body-md text-text-primary">
                {company.subscriptionExpiryDate ? formatDate(company.subscriptionExpiryDate) : 'No end date'}
              </dd>
            </div>
            <div>
              <dt className="text-label-sm text-text-secondary">Trial</dt>
              <dd className="text-body-md text-text-primary">
                {trialRunning ? 'Running' : trialEnded ? 'Ended' : company.trialConvertedAt ? 'Converted' : 'Never'}
              </dd>
            </div>
            <div>
              <dt className="text-label-sm text-text-secondary">Requested plan</dt>
              <dd className="text-body-md text-text-primary">{company.requestedPlan ?? '—'}</dd>
            </div>
          </dl>
          {/* While a deletion holds it, the notice above the page says so. */}
          {company.suspendedAt && !deletionHoldsAccount(company.deletion) && (
            <p className="mt-md rounded-md bg-warning-lighter p-sm text-body-sm text-text-primary">
              Suspended {formatDate(company.suspendedAt)}
              {company.suspensionReason ? ` — ${company.suspensionReason}` : ''}
            </p>
          )}
          <div className="mt-md flex flex-wrap gap-xs">
            {(trialRunning || trialEnded) && (
              <Button size="sm" variant="secondary" onClick={() => setTrialAction('extend')}>
                Extend trial
              </Button>
            )}
            {trialRunning && (
              <Button size="sm" variant="secondary" onClick={() => setTrialAction('end')}>
                End trial early
              </Button>
            )}
            {!company.isTrial && (
              <Button size="sm" variant="secondary" onClick={() => setTrialAction('grant')}>
                Grant a trial
              </Button>
            )}
          </div>
        </Card>

        <Card className="p-lg" data-testid="label-card">
          <h2 className="mb-md text-h4 text-text-primary">Account label</h2>
          <CompanyLabelControl company={company} onChanged={() => afterCompanyDecision(company.id)} />
        </Card>
      </div>

      <Card className="p-lg">
        <h2 className="mb-md text-h4 text-text-primary">Trial claims</h2>
        {claims.isLoading ? (
          <p className="text-body-sm text-text-tertiary">Loading…</p>
        ) : !claims.data && claims.isError ? (
          // Never "no trial has been claimed" on a failed load: that is what a
          // reviewer reads before granting another one.
          <ErrorBanner error={claims.error} fallback="The trial claims could not be loaded." onRetry={() => claims.refetch()} />
        ) : (claims.data ?? []).length === 0 ? (
          <p className="text-body-sm text-text-tertiary">No trial has been claimed by this company or its owner.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border-light">
            {(claims.data ?? []).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-sm py-sm">
                <span className="text-body-sm text-text-primary">
                  {c.companyName ?? 'Deleted company'} · {c.sameCompany ? 'this company' : 'same owner'}
                  {c.source ? ` · ${c.source}` : ''}
                  {c.releaseReason ? ` · released (${c.releaseReason})` : ''}
                </span>
                <span className="flex items-center gap-sm">
                  <span className="text-body-sm text-text-secondary">{formatDate(c.createdAt)}</span>
                  <StatusBadge status={c.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-lg">
        <h2 className="mb-md text-h4 text-text-primary">Applications for full access</h2>
        {applications.isLoading ? (
          <p className="text-body-sm text-text-tertiary">Loading…</p>
        ) : !applications.data && applications.isError ? (
          <ErrorBanner
            error={applications.error}
            fallback="The applications could not be loaded."
            onRetry={() => applications.refetch()}
          />
        ) : (applications.data ?? []).length === 0 ? (
          <p className="text-body-sm text-text-tertiary">This company has not applied for full access.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border-light">
            {(applications.data ?? []).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-sm py-sm">
                <span className="min-w-0">
                  <Link to={`/applications/${a.id}`} className="text-label-md text-text-primary hover:text-primary hover:underline">
                    {a.stageLabel}
                    {a.requestedPlanLabel ? ` · ${planAsked(null, a.requestedPlanLabel)}` : ''}
                  </Link>
                  <span className="block text-caption text-text-secondary">
                    {a.detailsGiven ? (a.sizeSummary ?? 'Details given') : 'Details not given'}
                  </span>
                </span>
                <span className="flex items-center gap-sm">
                  <span className="text-body-sm text-text-secondary">{formatDate(a.createdAt)}</span>
                  <StatusBadge
                    status={a.status === 'approved' ? 'active' : a.status}
                    label={a.status === 'submitted' ? 'New' : a.status === 'approved' ? 'Approved' : 'Rejected'}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {!deletionHoldsAccount(company.deletion) && (
        <Card className="border border-danger p-lg">
          <h2 className="mb-xs text-h4 text-danger">Danger zone</h2>
          <p className="mb-md text-body-sm text-text-secondary">
            Deleting removes the company, its books and files, and users who belong to no other company.{' '}
            {company.isDemo
              ? 'It is a tester, so it is deleted at once and cannot be undone.'
              : 'Everyone is signed out at once; the data is deleted after 30 days, and you can restore it until then.'}{' '}
            A final backup is kept for 30 days when it has posted books.
          </p>
          <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
            Delete company…
          </Button>
        </Card>
      )}

      <Dialog
        open={trialAction !== null}
        onOpenChange={(o) => {
          if (!o) {
            setTrialAction(null);
            setReason('');
          }
        }}
        title={
          trialAction === 'extend' ? 'Extend the trial' : trialAction === 'end' ? 'End the trial early' : 'Grant a free trial'
        }
        description={
          trialAction === 'extend'
            ? 'Adds days from today or from the current end, whichever is later. The owner is emailed.'
            : trialAction === 'end'
              ? 'Access stops now; data is kept and the owner can still download a backup. The owner is emailed.'
              : 'Starts a trial outside the usual identity checks. Use it for a deliberate exception.'
        }
      >
        <div className="flex flex-col gap-md px-lg py-md">
          {trialAction === 'extend' && (
            <Input label="Days (1–30)" type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} />
          )}
          <Textarea label="Reason (audited)" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex justify-end gap-sm">
            <Button variant="secondary" onClick={() => setTrialAction(null)} disabled={act.isPending}>
              Cancel
            </Button>
            <Button
              variant={trialAction === 'end' ? 'danger' : 'primary'}
              disabled={!canSubmit || act.isPending}
              onClick={() => act.mutate()}
            >
              {act.isPending ? 'Working…' : 'Confirm'}
            </Button>
          </div>
        </div>
      </Dialog>

      <DeleteCompanyDialog company={company} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </>
  );
}

function DeleteCompanyDialog({
  company,
  open,
  onOpenChange,
}: {
  company: CompanyDetail;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${company.name}`}
      description="Read what will be removed, then type the company name exactly."
    >
      {open ? <DeleteForm company={company} onClose={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function DeleteForm({ company, onClose }: { company: CompanyDetail; onClose: () => void }) {
  const navigate = useNavigate();
  const { afterAccountChange } = useSettle();
  const preview = useQuery({
    queryKey: ['companies', 'detail', company.id, 'deletion-preview'],
    queryFn: () => getDeletionPreview(company.id),
  });
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [allowNewTrial, setAllowNewTrial] = useState<boolean | null>(null);
  const [job, setJob] = useState<DeletionJob | null>(null);
  const allow = allowNewTrial ?? preview.data?.allowNewTrialDefault ?? false;

  const run = useMutation({
    mutationFn: () => deleteCompany(company.id, { confirmName: typed.trim(), reason: reason.trim(), allowNewTrial: allow }),
    onSuccess: (j) => {
      setJob(j);
      if (j.status === 'scheduled') {
        toast.success('Deletion scheduled', {
          description: `${company.name} is locked now and will be deleted on ${formatDate(j.purgeAfter ?? '')}.`,
        });
        afterAccountChange(company.id);
      }
    },
    onError: (e: Error) => toast.error('Could not delete the company', { description: e.message }),
  });
  // A real company waits out the grace period; a tester is deleted now.
  const scheduled = job?.status === 'scheduled';

  // A deletion running now happens in the background; follow it until it finishes.
  const jobQ = useQuery({
    queryKey: ['company-deletions', job?.id],
    queryFn: () => getDeletionJob(job!.id),
    enabled: !!job && !scheduled,
    refetchInterval: (q) => {
      const s = q.state.data?.status ?? job?.status;
      return s === 'done' || s === 'completed' || s === 'failed' ? false : whileOnline(1500);
    },
  });
  const current = jobQ.data ?? job;
  const finished = current?.status === 'done' || current?.status === 'completed';

  useEffect(() => {
    if (!finished) return;
    toast.success('Company deleted', { description: company.name });
    afterAccountChange(company.id);
  }, [finished, company.id, company.name, afterAccountChange]);

  if (current && scheduled) {
    return (
      <div className="flex flex-col gap-md px-lg py-md" data-testid="deletion-scheduled">
        <p className="text-body-md text-text-primary">
          {company.name} is locked now and will be deleted on{' '}
          <strong className="font-semibold">{formatDate(current.purgeAfter ?? '')}</strong>.
        </p>
        <p className="text-body-sm text-text-secondary">
          Everyone is signed out and cannot sign in. Restore it from the company page or Deleted accounts any time
          before then. Its email can sign up again after that date.
        </p>
        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    );
  }

  if (current) {
    return (
      <div className="flex flex-col gap-md px-lg py-md" data-testid="deletion-progress">
        <p className="text-body-md text-text-primary">
          Status: <StatusBadge status={current.status} />
        </p>
        {current.error && <p className="text-body-sm text-danger">{current.error}</p>}
        {finished && (
          <p className="text-body-sm text-text-secondary">
            {current.usersDeleted ?? 0} users deleted · {current.membershipsRemoved ?? 0} memberships removed ·{' '}
            {current.filesDeleted ?? 0} files deleted
            {current.finalBackupId ? ' · final backup kept 30 days (Deleted accounts)' : ''}
          </p>
        )}
        <div className="flex justify-end">
          <Button onClick={() => (finished ? navigate('/companies') : onClose())}>{finished ? 'Done' : 'Close'}</Button>
        </div>
      </div>
    );
  }

  const p = preview.data;
  return (
    <div className="flex flex-col gap-md px-lg py-md">
      {preview.isLoading ? (
        <p className="text-body-sm text-text-tertiary">Counting what would be removed…</p>
      ) : p ? (
        <ul className="flex flex-col gap-xxs text-body-sm text-text-primary" data-testid="deletion-preview">
          <li>{p.totalRows.toLocaleString()} rows across {Object.values(p.rowCounts).filter((n) => n > 0).length} tables</li>
          <li>{p.files} stored files</li>
          <li>
            {p.usersDeleted} users deleted · {p.membershipsRemoved} keep their other companies
          </li>
          <li>
            {p.postedEntries} posted journal entries
            {p.finalBackup ? ' — a final backup is kept for 30 days' : ''}
          </li>
          {p.deleteOn ? (
            <li>
              Locked now; deleted on <strong className="font-semibold">{formatDate(p.deleteOn)}</strong>. You can
              restore it until then.
            </li>
          ) : (
            <li>{p.isDemo ? 'Marked as a tester, so it is deleted now.' : 'Deleted now.'} This cannot be undone.</li>
          )}
        </ul>
      ) : (
        <ErrorBanner error={preview.error} fallback="The preview could not be loaded." onRetry={() => preview.refetch()} />
      )}
      <label className="flex items-start gap-sm text-body-sm text-text-primary">
        <input type="checkbox" className="mt-[3px]" checked={allow} onChange={(e) => setAllowNewTrial(e.target.checked)} />
        <span>
          Allow a new free trial for this owner&apos;s email, phone and tax number
          <span className="block text-text-secondary">Leave off for a real customer: their trial was used.</span>
        </span>
      </label>
      <Textarea label="Reason (audited)" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      <Input
        label={`Type ${company.name} to confirm`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoComplete="off"
      />
      <div className="flex justify-end gap-sm">
        <Button variant="secondary" onClick={onClose} disabled={run.isPending}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={!confirmationMatches(typed, company.name) || reason.trim().length < 3 || run.isPending || !p}
          onClick={() => run.mutate()}
        >
          {run.isPending ? 'Working…' : p?.deleteOn ? 'Schedule deletion' : 'Delete permanently'}
        </Button>
      </div>
    </div>
  );
}

export default CompanyLaunchPanel;
