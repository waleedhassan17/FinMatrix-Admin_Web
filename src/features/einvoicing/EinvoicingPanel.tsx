// ═══════════════════════════════════════════════════════
// FinMatrix Admin — One company's e-invoicing
// ═══════════════════════════════════════════════════════
// On the company detail page: the switch with its country, and once it is on,
// what support needs to answer "why is my invoice stuck" — what is waiting and
// since when, what FBR or ZATCA refused, the FBR connection or the device
// certificates, and a retry. Nothing secret is in these responses: FinMatrix
// support never sees, and never asks for, a token or a one-time password.

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TablePager } from '@/components/ui/DataTable';
import { StatTile } from '@/components/ui/StatTile';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  canRetry,
  certificateState,
  documentName,
  EINV_COUNTRIES,
  einvCounts,
  WAITING_STATUSES,
  waitedFor,
  type EinvCountry,
  type EinvDocumentRow,
  type EinvSummary,
} from '@/models/einvoicing';
import type { CompanyDetail } from '@/models/platform';
import {
  getEinvSummary,
  listEinvDocuments,
  retryEinvDocument,
} from '@/networks/superAdmin/einvoicingAdminNetwork';
import { formatDate, formatDateTime } from '@/utils/date';
import { formatMoney } from '@/utils/money';

import { EinvoicingDialog } from './EinvoicingDialog';

type View = 'issues' | 'waiting' | 'all';
const VIEWS: { id: View; label: string }[] = [
  { id: 'issues', label: 'Needs a fix' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'all', label: 'All' },
];

const FBR_STATUS: Record<string, { label: string; tone: string; help: string }> = {
  setup: { label: 'Not connected', tone: 'draft', help: 'The owner pastes the FBR token in Settings › E-invoicing.' },
  testing: { label: 'Testing', tone: 'pending', help: 'A token is saved. The owner runs the FBR tests, then goes live.' },
  live: { label: 'Live', tone: 'active', help: 'Invoices go to FBR.' },
  paused: {
    label: 'Paused',
    tone: 'failed',
    help: 'FBR refused the token, so sending stopped. The owner gets a new token from IRIS and saves it.',
  },
  unavailable: { label: 'Not answering', tone: 'failed', help: 'The e-invoicing service did not answer. Try again in a minute.' },
};

export function EinvoicingPanel({ company }: { company: CompanyDetail }) {
  const [open, setOpen] = useState(false);

  // Asked for every company: it also says which countries this server offers.
  const summary = useQuery({
    queryKey: ['companies', 'detail', company.id, 'einvoicing', 'summary'],
    queryFn: () => getEinvSummary(company.id),
    enabled: company.einvoicingEnabled !== undefined,
  });

  // A server without e-invoicing has nothing to show or switch.
  if (company.einvoicingEnabled === undefined) return null;

  const on = !!company.einvoicingEnabled;
  const s = summary.data;
  const counts = s ? einvCounts(s) : null;
  const authority = company.country ? EINV_COUNTRIES[company.country].authority : null;
  const countries: readonly EinvCountry[] = s?.availableCountries ?? (company.country ? [company.country] : []);

  return (
    <section className="flex flex-col gap-lg" aria-labelledby="einv-heading">
      <Card className="p-lg">
        <div className="flex flex-wrap items-start justify-between gap-md">
          <div className="min-w-0">
            <h2 id="einv-heading" className="flex flex-wrap items-center gap-xs text-h4 text-text-primary">
              E-invoicing
              <StatusBadge status={on ? 'active' : 'inactive'} label={on ? `On · ${authority ?? ''}` : 'Off'} />
            </h2>
            <p className="mt-xxs text-body-sm text-text-secondary">
              {on
                ? `Invoices go to ${authority} before they count.`
                : 'Off: this company’s invoices work as they always have.'}
            </p>
            {on && s && !s.company.effective && (
              <p className="mt-xs text-body-sm text-warning">
                Switched on, but not working yet: this server or the company’s plan does not offer it.
              </p>
            )}
            {on && s && !s.company.profileConnected && (
              <p className="mt-xs text-body-sm text-warning">
                The owner has not completed Settings › E-invoicing, so nothing can be sent yet.
              </p>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setOpen(true)}
            disabled={!company.country && countries.length === 0}
          >
            {on || company.country ? 'Change' : 'Set up'}
          </Button>
        </div>
        {summary.isError && (
          <div className="mt-md">
            <ErrorBanner
              error={summary.error}
              fallback="E-invoicing health could not be loaded."
              onRetry={() => void summary.refetch()}
            />
          </div>
        )}
        {s && s.availableCountries.length === 0 && (
          <p className="mt-sm text-body-sm text-text-tertiary">This server has no e-invoicing country switched on.</p>
        )}
      </Card>

      {s && counts && (on || counts.total > 0) && <Health companyId={company.id} s={s} counts={counts} />}

      {/* Remounted when opened: fresh fields, as FeatureOverrideDialog does. */}
      <EinvoicingDialog
        key={`${company.id}-${open}`}
        company={company}
        open={open}
        onOpenChange={setOpen}
        availableCountries={countries}
        countryLocked={!!counts && counts.valid + counts.needsFix + (s?.waiting.count ?? 0) > 0}
      />
    </section>
  );
}

function Health({
  companyId,
  s,
  counts,
}: {
  companyId: string;
  s: EinvSummary;
  counts: { valid: number; needsFix: number };
}) {
  // Read once per mount: "waiting 3 h" does not need to tick.
  const [now] = useState(() => Date.now());
  const waited = waitedFor(s.waiting.oldestSince, now);

  return (
    <>
      <div className="grid gap-md sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Valid e-invoices" value={String(counts.valid)} tone="success" />
        <StatTile
          label="Waiting"
          value={String(s.waiting.count)}
          hint={waited && s.waiting.count > 0 ? `Oldest has waited ${waited}` : undefined}
          tone={s.waiting.count > 0 ? 'warning' : 'default'}
        />
        <StatTile
          label="Needs a fix"
          value={String(counts.needsFix)}
          tone={counts.needsFix > 0 ? 'danger' : 'default'}
        />
        <StatTile
          label="Valid, not in the books"
          value={String(s.notInBooks)}
          hint={s.notInBooks > 0 ? 'Often stock: the goods were not on hand' : undefined}
          tone={s.notInBooks > 0 ? 'danger' : 'default'}
        />
      </div>

      {s.company.country === 'PK' && s.fbrConnection && <FbrCard connection={s.fbrConnection} />}
      {s.company.country === 'SA' && <DevicesCard devices={s.devices} now={now} />}
      <DocumentsCard companyId={companyId} />
    </>
  );
}

function FbrCard({ connection }: { connection: NonNullable<EinvSummary['fbrConnection']> }) {
  const state = FBR_STATUS[connection.status] ?? FBR_STATUS.setup;
  return (
    <Card className="p-lg">
      <h3 className="flex flex-wrap items-center gap-xs text-h4 text-text-primary">
        FBR connection
        <StatusBadge status={state.tone} label={state.label} />
      </h3>
      <p className="mt-xxs text-body-sm text-text-secondary">{state.help}</p>
      {connection.status !== 'unavailable' && (
        <p className="mt-xs text-body-sm text-text-secondary">
          {connection.environment === 'production' ? 'Production token' : 'Sandbox token'}{' '}
          {connection.configured ? `saved ${formatDate(connection.updatedAt)}` : 'not saved'}
          {connection.scenariosPassed?.length ? ` · Tests passed: ${connection.scenariosPassed.join(', ')}` : ''}
        </p>
      )}
    </Card>
  );
}

function DevicesCard({ devices, now }: { devices: EinvSummary['devices']; now: number }) {
  return (
    <Card className="p-lg">
      <h3 className="mb-md text-h4 text-text-primary">Devices and certificates</h3>
      {devices.length === 0 ? (
        <p className="text-body-sm text-text-tertiary">No device is registered with ZATCA yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-light">
          {devices.map((d) => {
            const cert = certificateState(d.certNotAfter, now);
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-sm py-sm">
                <div className="min-w-0">
                  <p className="truncate text-label-md text-text-primary">{d.name}</p>
                  <p
                    className={
                      cert?.tone === 'ok' || !cert
                        ? 'text-body-sm text-text-secondary'
                        : cert.tone === 'expired'
                          ? 'text-body-sm text-danger'
                          : 'text-body-sm text-warning'
                    }
                  >
                    {!cert
                      ? 'No certificate yet'
                      : cert.tone === 'expired'
                        ? `Certificate expired ${formatDate(d.certNotAfter)}: renew it in E-invoicing › Devices`
                        : cert.tone === 'soon'
                          ? `Certificate ends in ${cert.daysLeft} days (${formatDate(d.certNotAfter)})`
                          : `Certificate valid to ${formatDate(d.certNotAfter)}`}
                  </p>
                </div>
                <StatusBadge status={d.status} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function DocumentsCard({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>('issues');
  const [page, setPage] = useState(1);

  const docs = useQuery({
    queryKey: ['companies', 'detail', companyId, 'einvoicing', 'documents', { view, page }],
    queryFn: () =>
      listEinvDocuments(companyId, {
        issues: view === 'issues',
        status: view === 'waiting' ? WAITING_STATUSES : undefined,
        page,
      }),
    placeholderData: keepPreviousData,
  });

  const retry = useMutation({
    mutationFn: (d: EinvDocumentRow) => retryEinvDocument(companyId, d.docType, d.id),
    onSuccess: (r, d) => {
      // Valid with the authority but still refused by the books is not a success.
      if (!r.posted && canRetry({ einvStatus: r.einvStatus, posted: false }) && !WAITING_STATUSES.includes(r.einvStatus)) {
        toast.error(`${documentName(d)} is still not in the books`, { description: r.messages?.[0]?.message });
      } else {
        toast.success(`${documentName(d)}: ${r.statusText}`, {
          description: r.posted ? 'It is in the company’s books.' : undefined,
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['companies', 'detail', companyId, 'einvoicing'] });
    },
    onError: (e: Error) => toast.error('Could not retry', { description: e.message }),
  });

  const rows = docs.data?.rows ?? [];
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-sm p-lg pb-sm">
        <h3 className="text-h4 text-text-primary">E-invoices</h3>
        <div className="flex flex-wrap gap-xs">
          {VIEWS.map((v) => (
            <Chip
              key={v.id}
              active={view === v.id}
              onClick={() => {
                setView(v.id);
                setPage(1);
              }}
            >
              {v.label}
            </Chip>
          ))}
        </div>
      </div>

      {docs.isError && rows.length === 0 ? (
        <div className="p-lg pt-sm">
          <ErrorBanner
            error={docs.error}
            fallback="The company’s e-invoices could not be loaded."
            onRetry={() => void docs.refetch()}
          />
        </div>
      ) : docs.isPending ? (
        <p className="px-lg pb-lg text-body-sm text-text-tertiary">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="px-lg pb-lg text-body-sm text-text-tertiary">
          {view === 'issues'
            ? 'Nothing needs a fix.'
            : view === 'waiting'
              ? 'Nothing is waiting.'
              : 'No e-invoices yet.'}
        </p>
      ) : (
        <ul className="divide-y divide-border-light border-t border-border-light">
          {rows.map((d) => {
            const currency = d.currency && d.currency !== 'PKR' ? `${d.currency} ` : undefined;
            return (
              <li key={`${d.docType}-${d.id}`} className="flex flex-col gap-xs px-lg py-sm sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-xs text-label-md text-text-primary">
                    {documentName(d)}
                    <StatusBadge status={d.einvStatus} label={sentence(d.statusText)} />
                  </p>
                  <p className="text-body-sm text-text-secondary">
                    {[d.customerName, formatMoney(d.total, currency), formatDateTime(d.einvStatusAt ?? d.date)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {d.messages.slice(0, 2).map((m, i) => (
                    <p key={i} className="text-body-sm text-danger">
                      {m.message}
                      {m.code ? <span className="text-text-tertiary"> ({m.code})</span> : null}
                    </p>
                  ))}
                  {d.einvStatus === 'uncertain' && (
                    <p className="text-body-sm text-text-secondary">
                      Only the company can resolve this: they check IRIS and record what they find.
                    </p>
                  )}
                </div>
                {canRetry(d) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0 self-start"
                    disabled={retry.isPending}
                    onClick={() => retry.mutate(d)}
                  >
                    {retry.isPending && retry.variables?.id === d.id
                      ? 'Working…'
                      : d.posted || WAITING_STATUSES.includes(d.einvStatus)
                        ? 'Try again'
                        : 'Post to the books'}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <TablePager page={page} totalPages={docs.data?.pages ?? 1} total={docs.data?.total} onPage={setPage} />
    </Card>
  );
}

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export default EinvoicingPanel;
