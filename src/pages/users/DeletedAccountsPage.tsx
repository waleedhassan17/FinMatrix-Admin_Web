// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Deleted accounts
// ═══════════════════════════════════════════════════════
// Two lists:
//   Scheduled for deletion  companies and people locked now and deleted on a
//                           date, and deletions that failed. Restore one, or
//                           delete it now (Try again for a failed one).
//   Deleted                 the platform audit of every deleted company and
//                           user — who, when, why — which outlives the data
//                           itself. A company with real books has a final
//                           backup for 30 days; download it here.

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { MoreActionsMenu, PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { DeletionBadge, type DeletionTarget } from '@/features/accounts/deletion';
import { useDeletionActions } from '@/features/accounts/useDeletionActions';
import { deletionRestorable } from '@/models/platform';
import {
  downloadFinalBackup,
  listDeletedAccounts,
  listScheduledDeletions,
  type DeletedAccount,
} from '@/networks/superAdmin/launchAdminNetwork';
import { formatDate, formatDateTime } from '@/utils/date';

type Row = { row: { original: DeletedAccount } };

/** One row of the scheduled list, company or person. */
interface ScheduledRow {
  target: DeletionTarget;
  link: string | null;
  contact: string | null;
  reason: string;
  requestedAt: string;
  requestedBy: string | null;
  error: string | null;
}
type ScheduledCell = { row: { original: ScheduledRow } };

const fileSize = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function DeletedAccountsPage() {
  const list = useQuery({ queryKey: ['deleted-accounts'], queryFn: listDeletedAccounts });
  const scheduled = useQuery({ queryKey: ['deleted-accounts', 'scheduled'], queryFn: listScheduledDeletions });
  const deletion = useDeletionActions();

  const scheduledRows: ScheduledRow[] = [
    ...(scheduled.data?.companies ?? []).map((c) => ({
      target: {
        kind: 'company' as const,
        deletionId: c.id,
        name: c.companyName,
        status: c.status,
        purgeAfter: c.purgeAfter,
        companyId: c.companyId,
      },
      link: `/companies/${c.companyId}`,
      contact: c.ownerEmail ?? c.ownerName,
      reason: c.reason,
      requestedAt: c.requestedAt,
      requestedBy: c.requestedByLabel,
      error: c.error,
    })),
    ...(scheduled.data?.users ?? []).map((u) => ({
      target: {
        kind: 'user' as const,
        deletionId: u.id,
        name: u.displayName ?? u.email ?? u.username ?? 'User',
        status: u.status,
        purgeAfter: u.purgeAfter,
      },
      link: null,
      contact: u.email ?? u.username,
      reason: u.reason,
      requestedAt: u.requestedAt,
      requestedBy: u.requestedByLabel,
      error: u.error,
    })),
  ];

  const scheduledColumns = [
    {
      header: 'Account',
      id: 'account',
      cell: ({ row }: ScheduledCell) => (
        <div className="min-w-0">
          {row.original.link ? (
            <Link to={row.original.link} className="truncate text-label-md text-text-primary hover:text-primary hover:underline">
              {row.original.target.name}
            </Link>
          ) : (
            <p className="truncate text-label-md text-text-primary">{row.original.target.name}</p>
          )}
          <p className="truncate text-caption text-text-secondary">
            {row.original.target.kind === 'company' ? 'Company' : 'User'}
            {row.original.contact ? ` · ${row.original.contact}` : ''}
          </p>
        </div>
      ),
    },
    {
      header: 'Deleting on',
      id: 'when',
      cell: ({ row }: ScheduledCell) => (
        <div className="flex flex-col items-start gap-xxs">
          <DeletionBadge
            deletion={{
              id: row.original.target.deletionId,
              status: row.original.target.status,
              purgeAfter: row.original.target.purgeAfter,
              reason: row.original.reason,
              requestedAt: row.original.requestedAt,
              error: row.original.error,
            }}
          />
          {row.original.error && <span className="line-clamp-2 max-w-card text-caption text-danger">{row.original.error}</span>}
        </div>
      ),
    },
    {
      header: 'Reason',
      id: 'reason',
      cell: ({ row }: ScheduledCell) => (
        <div className="min-w-0">
          <span className="line-clamp-2 max-w-card text-body-sm">{row.original.reason}</span>
          <span className="block text-caption text-text-secondary">
            {formatDate(row.original.requestedAt)}
            {row.original.requestedBy ? ` · ${row.original.requestedBy}` : ''}
          </span>
        </div>
      ),
    },
    {
      header: '',
      id: 'actions',
      cell: ({ row }: ScheduledCell) => {
        const t = row.original.target;
        if (!deletionRestorable({ ...t, id: t.deletionId, reason: '', requestedAt: '', error: null })) return null;
        return (
          <div className="flex items-center gap-xs">
            <Button size="sm" variant="secondary" onClick={() => deletion.request(t, 'restore')}>
              Restore
            </Button>
            <MoreActionsMenu
              label={`More actions for ${t.name}`}
              actions={[
                {
                  label: t.status === 'failed' ? 'Try again' : 'Delete now',
                  destructive: true,
                  onSelect: () => deletion.request(t, 'runNow'),
                },
              ]}
            />
          </div>
        );
      },
    },
  ];

  const download = async (r: DeletedAccount) => {
    if (!r.finalBackup) return;
    try {
      const blob = await downloadFinalBackup(r.finalBackup.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `final-backup-${(r.companyName ?? r.companyId ?? 'company').replace(/[^\w-]+/g, '-')}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error('Could not download the backup', { description: (e as Error).message });
    }
  };

  const columns = [
    { header: 'When', id: 'at', cell: ({ row }: Row) => formatDateTime(row.original.at) },
    {
      header: 'What',
      id: 'what',
      cell: ({ row }: Row) => (
        <div className="min-w-0">
          <p className="truncate text-label-md text-text-primary">
            {row.original.action === 'company_deleted' ? row.original.companyName ?? 'Company' : 'User'}
          </p>
          <p className="truncate text-caption text-text-secondary">{row.original.action.replace('_', ' ')}</p>
        </div>
      ),
    },
    { header: 'By', id: 'by', cell: ({ row }: Row) => row.original.actorLabel ?? row.original.actorUserId ?? '—' },
    { header: 'Reason', id: 'reason', cell: ({ row }: Row) => <span className="line-clamp-2 max-w-card text-body-sm">{row.original.reason ?? '—'}</span> },
    {
      header: 'Final backup',
      id: 'backup',
      cell: ({ row }: Row) =>
        row.original.finalBackup ? (
          <Button size="sm" variant="secondary" onClick={() => void download(row.original)}>
            <Download className="size-4" /> {fileSize(row.original.finalBackup.sizeBytes)} · until {formatDate(row.original.finalBackup.expiresAt)}
          </Button>
        ) : (
          <span className="text-body-sm text-text-tertiary">—</span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader title="Deleted accounts" description="The record of every deletion, kept after the data is gone. Final backups last 30 days." />

      <section aria-labelledby="scheduled-heading" className="flex flex-col gap-sm">
        <h2 id="scheduled-heading" className="text-h4 text-text-primary">
          Scheduled for deletion
        </h2>
        {scheduled.isError && scheduledRows.length > 0 && (
          <ErrorBanner error={scheduled.error} fallback="The scheduled list could not be loaded." onRetry={() => scheduled.refetch()} />
        )}
        <DataTable
          columns={scheduledColumns as never}
          data={scheduledRows}
          isLoading={scheduled.isLoading}
          error={scheduled.isError ? scheduled.error : undefined}
          onRetry={() => scheduled.refetch()}
          errorFallback="The scheduled list could not be loaded."
          empty={<p className="p-lg text-body-sm text-text-tertiary">Nothing is waiting to be deleted.</p>}
        />
      </section>

      <h2 className="text-h4 text-text-primary">Deleted</h2>
      {/* With nothing to show, the table itself says why; with rows, they may be stale. */}
      {list.isError && (list.data ?? []).length > 0 && <ErrorBanner error={list.error} fallback="The log could not be loaded." onRetry={() => list.refetch()} />}
      <DataTable
        columns={columns as never}
        data={list.data ?? []}
        isLoading={list.isLoading}
        error={list.isError ? list.error : undefined}
        onRetry={() => list.refetch()}
        errorFallback="The log could not be loaded."
        empty={<p className="p-lg text-body-sm text-text-tertiary">Nothing has been deleted.</p>}
      />

      {deletion.dialogs}
    </div>
  );
}

export default DeletedAccountsPage;
