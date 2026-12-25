// ═══════════════════════════════════════════════════════
// FinMatrix Admin — One application for full access
// ═══════════════════════════════════════════════════════
// Everything needed to decide it, on one page:
//   the answers     Business, Size, Volume and current system, Contact (call,
//                   WhatsApp, email), the owner's note
//   the account     its label (set here), how long it has existed, its trial
//                   or plan, how much it is really used, what it has entered
//   the history     earlier applications from the same company
// Approve and Reject go through the decision the server names: a sign-up is
// decided on the company, an activation on its review-queue submission.

import { useMutation, useQuery } from '@tanstack/react-query';
import { MessageCircle, Phone, Mail } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Textarea } from '@/components/ui/Field';
import { KeyValueList } from '@/components/ui/KeyValueList';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { CompanyLabelBadge } from '@/features/companies/CompanyLabelBadge';
import { CompanyLabelControl } from '@/features/companies/CompanyLabelControl';
import { PlanTermsDialog } from '@/features/launch/PlanTermsDialog';
import { useSettle } from '@/features/platform/invalidation';
import { planAsked, waLink } from '@/models/launchAdmin';
import { REJECT_REASONS } from '@/models/platform';
import {
  approveCompany,
  approveSubmission,
  rejectCompany,
  rejectSubmission,
  type PlanTerms,
} from '@/networks/superAdmin/launchAdminNetwork';
import { getApplication, type ApplicationDetail } from '@/networks/superAdmin/applicationsNetwork';
import { formatDate, formatDateTime } from '@/utils/date';

const STATUS_TEXT = { submitted: 'New', approved: 'Approved', rejected: 'Rejected' } as const;
const STATUS_BADGE = { submitted: 'submitted', approved: 'active', rejected: 'rejected' } as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-lg">
      <h2 className="mb-md text-h4 text-text-primary">{title}</h2>
      {children}
    </Card>
  );
}

const or = (v: ReactNode) => (v === null || v === undefined || v === '' ? <span className="text-text-tertiary">Not given</span> : v);

export function ApplicationDetailPage() {
  const { id = '' } = useParams();
  const { afterCompanyDecision, afterSubmissionDecision } = useSettle();
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');

  const q = useQuery({ queryKey: ['applications', 'detail', id], queryFn: () => getApplication(id), enabled: !!id });

  const decide = useMutation({
    mutationFn: async ({ d, terms }: { d: ApplicationDetail; terms?: PlanTerms | null }) => {
      const decision = d.decision;
      if (!decision) throw new Error('This application has already been decided.');
      if (dialog === 'approve') {
        return decision.kind === 'company'
          ? approveCompany(decision.id, terms ?? {})
          : approveSubmission(decision.id, terms ?? {});
      }
      return decision.kind === 'company' ? rejectCompany(decision.id, reason.trim()) : rejectSubmission(decision.id, reason.trim());
    },
    onSuccess: (_r, { d }) => {
      toast.success(dialog === 'approve' ? 'Approved' : 'Rejected', { description: d.company.name });
      if (d.decision?.kind === 'submission') afterSubmissionDecision();
      afterCompanyDecision(d.company.id);
      void q.refetch();
      setDialog(null);
      setReason('');
    },
    onError: (e: Error) => toast.error('Could not record the decision', { description: e.message }),
  });

  if (q.isLoading) {
    return (
      <div className="flex flex-col gap-lg">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-lg">
        <PageHeader title="Application" back={{ to: '/applications', label: 'Applications' }} />
        <ErrorBanner error={q.error} fallback="This application could not be loaded." onRetry={() => q.refetch()} />
      </div>
    );
  }

  const d = q.data;
  const a = d.application;
  const c = d.company;
  const e = d.evidence;
  const open = a.status === 'submitted' && !!d.decision;
  const section = (key: string) => a.sections.find((s) => s.key === key);
  const lines = (key: string) =>
    (section(key)?.lines ?? []).map((l) => ({ label: l.label, value: or(l.value) }));

  const phone = a.contact.phone ?? c.owner.phone;
  const email = a.contact.email ?? c.owner.email;
  const trialText = e.trial
    ? e.trial.running
      ? `Running, ends ${e.trial.endsAt ? formatDate(e.trial.endsAt) : '—'}`
      : e.trial.convertedAt
        ? `Converted ${formatDate(e.trial.convertedAt)}`
        : 'Ended'
    : 'Never had one';
  const usage =
    e.activeDaysLast30 > 0
      ? `${e.activeDaysLast30} day${e.activeDaysLast30 === 1 ? '' : 's'}, ${e.activeMinutesLast30} min in the last 30 days`
      : 'Not used in the last 30 days';

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader
        title={c.name}
        back={{ to: '/applications', label: 'Applications' }}
        status={
          <>
            <StatusBadge status={STATUS_BADGE[a.status]} label={STATUS_TEXT[a.status]} />
            <CompanyLabelBadge row={c} />
          </>
        }
        meta={[a.stageLabel, `Received ${formatDateTime(a.createdAt)}`, a.requestedPlan || a.requestedPlanLabel ? `Plan asked for: ${planAsked(a.requestedPlan, a.requestedPlanLabel)}` : null]}
        actions={
          open ? (
            <>
              <Button variant="secondary" onClick={() => setDialog('reject')}>
                Reject
              </Button>
              <Button onClick={() => setDialog('approve')}>Approve</Button>
            </>
          ) : undefined
        }
      />

      {!a.detailsGiven && (
        <Card className="p-md">
          <p className="text-body-sm text-text-secondary">
            Sent from an older version of the app, so the business gave no details. The contact below comes from the owner’s
            account. A call is the quickest way to find out more.
          </p>
        </Card>
      )}
      {a.status !== 'submitted' && (
        <Card className="p-md">
          <p className="text-body-sm text-text-primary">
            {STATUS_TEXT[a.status]} {a.decidedAt ? formatDateTime(a.decidedAt) : ''}
            {a.decisionNote ? ` — ${a.decisionNote}` : ''}
          </p>
        </Card>
      )}

      <div className="grid gap-lg lg:grid-cols-3">
        <div className="flex flex-col gap-lg lg:col-span-2">
          <Section title="Contact">
            <KeyValueList items={lines('contact')} />
            <div className="mt-md flex flex-wrap gap-xs">
              {phone && (
                <Button asChild size="sm" variant="secondary">
                  <a href={`tel:${phone}`}>
                    <Phone className="size-4" aria-hidden="true" />
                    Call
                  </a>
                </Button>
              )}
              {phone && (
                <Button asChild size="sm" variant="secondary">
                  <a href={waLink(phone)} target="_blank" rel="noreferrer">
                    <MessageCircle className="size-4" aria-hidden="true" />
                    WhatsApp
                  </a>
                </Button>
              )}
              {email && (
                <Button asChild size="sm" variant="secondary">
                  <a href={`mailto:${email}`}>
                    <Mail className="size-4" aria-hidden="true" />
                    Email
                  </a>
                </Button>
              )}
            </div>
          </Section>
          <Section title="Business">
            <KeyValueList items={lines('business')} />
          </Section>
          <div className="grid gap-lg md:grid-cols-2">
            <Section title="Size">
              <KeyValueList items={lines('size')} />
            </Section>
            <Section title="Volume and current system">
              <KeyValueList items={lines('volume')} />
            </Section>
          </div>
          {a.note && (
            <Section title="Their note">
              <p className="whitespace-pre-wrap text-body-md text-text-primary">{a.note}</p>
            </Section>
          )}
        </div>

        <div className="flex flex-col gap-lg">
          <Section title="Account">
            <CompanyLabelControl company={c} onChanged={() => void q.refetch()} />
            <KeyValueList
              className="mt-md"
              items={[
                {
                  label: 'Company',
                  value: (
                    <Link to={`/companies/${c.id}`} className="text-primary hover:underline">
                      Open company
                    </Link>
                  ),
                },
                { label: 'Signed up', value: `${formatDate(c.createdAt)} (${e.daysSinceSignup} days ago)` },
                { label: 'Owner', value: c.owner.name ?? '—' },
                { label: 'Owner email', value: `${c.owner.email ?? '—'}${c.owner.emailVerified ? '' : ' (not confirmed)'}` },
                { label: 'Free trial', value: trialText },
                { label: 'Plan', value: e.plan ? `${e.plan.label}${e.plan.endsAt ? `, ends ${formatDate(e.plan.endsAt)}` : ''}` : '—', hidden: !e.plan },
                { label: 'Use', value: usage },
                { label: 'Last active', value: e.lastActiveAt ? formatDateTime(e.lastActiveAt) : 'Never' },
                { label: 'Team', value: `${e.members} ${e.members === 1 ? 'person' : 'people'}` },
                { label: 'Entered', value: `${e.invoices} invoices · ${e.customers} customers · ${e.items} items` },
                { label: 'From a demo', value: 'Yes', hidden: !e.fromDemo },
                { label: 'Suspended', value: 'Yes', hidden: !c.suspended },
              ]}
            />
            {open && d.trialEligibility && (
              <p className="mt-md text-body-sm text-text-secondary">
                {d.trialEligibility.eligible
                  ? 'It can also be approved as a free trial.'
                  : `A free trial is not possible: ${d.trialEligibility.message ?? 'not eligible'}`}
              </p>
            )}
          </Section>

          {d.history.length > 0 && (
            <Section title="Earlier applications">
              <ul className="flex flex-col divide-y divide-border-light">
                {d.history.map((h) => (
                  <li key={h.id} className="py-xs first:pt-0 last:pb-0">
                    <Link to={`/applications/${h.id}`} className="text-label-md text-text-primary hover:text-primary hover:underline">
                      {h.stageLabel} · {STATUS_TEXT[h.status]}
                      {h.requestedPlanLabel ? ` · ${planAsked(null, h.requestedPlanLabel)}` : ''}
                    </Link>
                    <p className="text-caption text-text-secondary">
                      {formatDate(h.createdAt)}
                      {h.decisionNote ? ` — ${h.decisionNote}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>

      <PlanTermsDialog
        open={dialog === 'approve'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Approve ${c.name}`}
        description={
          d.decision?.kind === 'submission'
            ? 'Choose the plan and its end date. A running trial ends as converted. Nothing is charged.'
            : 'Choose the plan and its end date, or start it on its free trial. We email the owner.'
        }
        confirmLabel="Approve"
        allowTrial={d.decision?.kind === 'company' && d.trialEligibility?.eligible === true}
        requestedPlan={a.requestedPlan}
        busy={decide.isPending}
        onConfirm={(terms) => decide.mutate({ d, terms })}
      />

      <ConfirmDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => {
          if (!o) {
            setDialog(null);
            setReason('');
          }
        }}
        title={`Reject ${c.name}?`}
        description="The owner is emailed this reason."
        confirmLabel="Reject"
        destructive
        busy={decide.isPending}
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => decide.mutate({ d })}
      >
        <div className="flex flex-col gap-sm">
          <div className="flex flex-wrap gap-xs">
            {REJECT_REASONS.map((r) => (
              <Chip key={r} size="sm" active={reason === r} onClick={() => setReason(r)}>
                {r}
              </Chip>
            ))}
          </div>
          <Textarea label="Reason" rows={3} value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </div>
      </ConfirmDialog>
    </div>
  );
}

export default ApplicationDetailPage;
