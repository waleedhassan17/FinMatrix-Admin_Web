// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Scheduled deletion: badge, notice, Restore and Delete now
// ═══════════════════════════════════════════════════════
// Deleting a real company or person schedules it: the account is locked at
// once and deleted after the grace period (30 days) unless someone restores
// it; its email can sign up again only after that. Testers go at once.
//
// Here: its badge and the company page's notice. useDeletionActions (its own
// file) holds the two things anyone does to a deletion afterwards, so the words
// and confirmations are the same on the company page, Users and Deleted
// accounts:
//   Restore     cancel it. The account is reactivated, unless it was
//               suspended for another reason before the deletion.
//   Delete now  run it without waiting (the business asked to be erased), or
//   Try again   run one that failed (nothing was deleted; it stays locked).

import { Link } from 'react-router-dom';

import { MoreActionsMenu } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { deletionHoldsAccount, deletionRestorable, deletionRunning, type DeletionSummary } from '@/models/platform';
import { formatDate } from '@/utils/date';

export interface DeletionTarget {
  kind: 'company' | 'user';
  /** The deletion's id (not the company's or person's). */
  deletionId: string;
  name: string;
  status: string;
  purgeAfter: string | null;
  /** For a company: refreshes its page as well. */
  companyId?: string;
}

/** The badge for a deletion, wherever one shows: list rows, the Users page. */
export function DeletionBadge({ deletion }: { deletion: DeletionSummary | null | undefined }) {
  if (!deletionHoldsAccount(deletion) || !deletion) return null;
  if (deletion.status === 'failed') return <StatusBadge status="failed" label="Deletion failed" />;
  if (deletionRunning(deletion)) return <StatusBadge status="processing" label="Being deleted" />;
  return <StatusBadge status="suspended" label={`Deleting ${formatDate(deletion.purgeAfter)}`} />;
}

/**
 * On the company page while a deletion holds it: what is happening, when,
 * and why, with Restore as the primary action and Delete now behind More.
 * A plain card; the badge carries the state.
 */
export function CompanyDeletionNotice({
  company,
  onRequest,
}: {
  company: { id: string; name: string; deletion?: DeletionSummary | null };
  onRequest: (target: DeletionTarget, action: 'restore' | 'runNow') => void;
}) {
  const d = company.deletion;
  if (!d || !deletionHoldsAccount(d)) return null;
  const target: DeletionTarget = {
    kind: 'company',
    deletionId: d.id,
    name: company.name,
    status: d.status,
    purgeAfter: d.purgeAfter,
    companyId: company.id,
  };
  const failed = d.status === 'failed';
  const running = deletionRunning(d);

  return (
    <Card className="p-lg" data-testid="deletion-notice">
      <div className="flex flex-col gap-md sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-xs">
          <div className="flex flex-wrap items-center gap-sm">
            <h2 className="text-h4 text-text-primary">
              {failed ? 'Deletion did not finish' : running ? 'Being deleted' : 'Scheduled for deletion'}
            </h2>
            <DeletionBadge deletion={d} />
          </div>
          <p className="max-w-copy text-body-md text-text-primary">
            {failed ? (
              <>Nothing was deleted, and the company stays locked. Restore it, or try the deletion again.</>
            ) : running ? (
              <>
                This takes a minute. Its record will be in{' '}
                <Link to="/deleted-accounts" className="text-primary hover:underline">
                  Deleted accounts
                </Link>
                .
              </>
            ) : (
              <>
                Everyone is signed out. The company and all of its data will be deleted on{' '}
                <strong>{formatDate(d.purgeAfter)}</strong>. Restore it any time before then. Its email can sign up
                again after that date.
              </>
            )}
          </p>
          {failed && d.error && <p className="max-w-copy text-body-sm text-danger">{d.error}</p>}
          <p className="text-body-sm text-text-secondary">
            Reason: {d.reason} · Requested {formatDate(d.requestedAt)}
          </p>
        </div>
        {deletionRestorable(d) && (
          <div className="flex shrink-0 items-center gap-xs">
            <Button size="sm" onClick={() => onRequest(target, 'restore')}>
              Restore
            </Button>
            <MoreActionsMenu
              label="More deletion actions"
              actions={[
                { label: failed ? 'Try again' : 'Delete now', destructive: true, onSelect: () => onRequest(target, 'runNow') },
              ]}
            />
          </div>
        )}
      </div>
    </Card>
  );
}
