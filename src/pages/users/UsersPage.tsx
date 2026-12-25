// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Users (suspend, reactivate, delete)
// ═══════════════════════════════════════════════════════
// Every user across every company. Suspending ends all their sessions at
// once and refuses every way back in (sign-in, refresh, password reset);
// reactivating lets them sign in again. Deleting needs their email typed
// exactly and refuses the only owner of a company (delete the company). A
// real person is locked at once and deleted after 30 days, restorable until
// then; someone who only belongs to tester companies is deleted at once.

import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { MoreActionsMenu, PageHeader } from '@/components/layout/PageHeader';
import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DataTable, TablePager } from '@/components/ui/DataTable';
import { Textarea } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { SearchInput } from '@/components/ui/SearchInput';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { DeletionBadge, type DeletionTarget } from '@/features/accounts/deletion';
import { useDeletionActions } from '@/features/accounts/useDeletionActions';
import { useSettle } from '@/features/platform/invalidation';
import { confirmationMatches } from '@/models/launchAdmin';
import { deletionHoldsAccount, deletionRestorable } from '@/models/platform';
import {
  deleteUser,
  reinstateUser,
  searchUsers,
  suspendUser,
  type AdminUser,
  type UserDeletionResult,
} from '@/networks/superAdmin/launchAdminNetwork';
import { formatDate } from '@/utils/date';

const PAGE_SIZE = 25;
type Row = { row: { original: AdminUser } };
type Pending = { user: AdminUser; action: 'suspend' | 'reinstate' | 'delete' };

/** Belongs only to tester companies: deleted at once, not after 30 days. */
const testerOnly = (u: AdminUser) => (u.memberships ?? []).length > 0 && (u.memberships ?? []).every((m) => m.isDemo);
const nameOf = (u: AdminUser) => u.email ?? u.username ?? u.displayName;

export function UsersPage() {
  const [params, setParams] = useSearchParams();
  const { afterAccountChange } = useSettle();
  const deletion = useDeletionActions();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const [text, setText] = useState(q);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [allowNewTrial, setAllowNewTrial] = useState(false);

  useEffect(() => {
    const next = text.trim();
    if (next === q) return;
    const t = setTimeout(() => setParams(next ? { q: next } : {}, { replace: true }), 300);
    return () => clearTimeout(t);
  }, [text, q, setParams]);

  const list = useQuery({
    queryKey: ['users', 'list', { q, page }],
    queryFn: () => searchUsers({ q: q || undefined, page, limit: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const close = () => {
    setPending(null);
    setReason('');
    setTyped('');
    setAllowNewTrial(false);
  };

  const act = useMutation({
    mutationFn: ({ user, action }: Pending) => {
      if (action === 'suspend') return suspendUser(user.id, reason.trim());
      if (action === 'reinstate') return reinstateUser(user.id);
      return deleteUser(user.id, { confirmEmail: typed.trim(), reason: reason.trim(), allowNewTrial });
    },
    onSuccess: (r, { user, action }) => {
      const result = action === 'delete' ? (r as UserDeletionResult | undefined) : undefined;
      if (result?.scheduled) {
        toast.success('Deletion scheduled', {
          description: `${nameOf(user)} is locked now and will be deleted on ${formatDate(result.deletion?.purgeAfter)}.`,
        });
      } else {
        toast.success(action === 'suspend' ? 'User suspended' : action === 'reinstate' ? 'User reactivated' : 'User deleted', {
          description: nameOf(user),
        });
      }
      afterAccountChange();
      close();
    },
    onError: (e: Error) => toast.error('Could not update the user', { description: e.message }),
  });

  const columns = [
    {
      header: 'User',
      id: 'user',
      cell: ({ row }: Row) => (
        <div className="min-w-0">
          <p className="truncate text-label-lg text-text-primary">{row.original.displayName}</p>
          <p className="truncate text-body-sm text-text-secondary">{row.original.email ?? row.original.username ?? '—'}</p>
        </div>
      ),
    },
    { header: 'Role', id: 'role', cell: ({ row }: Row) => row.original.role },
    {
      header: 'Companies',
      id: 'companies',
      cell: ({ row }: Row) => (
        <div className="flex flex-col">
          {(row.original.memberships ?? []).slice(0, 3).map((m) => (
            <Link key={m.companyId} to={`/companies/${m.companyId}`} className="truncate text-body-sm text-primary hover:underline">
              {m.companyName} <span className="text-text-secondary">({m.role})</span>
            </Link>
          ))}
        </div>
      ),
    },
    {
      header: 'State',
      id: 'state',
      cell: ({ row }: Row) =>
        deletionHoldsAccount(row.original.deletion) ? (
          <DeletionBadge deletion={row.original.deletion} />
        ) : row.original.suspendedAt ? (
          <StatusBadge status="suspended" label="Suspended" />
        ) : row.original.isActive ? (
          <StatusBadge status="active" label="Active" />
        ) : (
          <StatusBadge status="inactive" label="Disabled by owner" />
        ),
    },
    { header: 'Joined', id: 'joined', cell: ({ row }: Row) => formatDate(row.original.createdAt) },
    {
      header: '',
      id: 'actions',
      cell: ({ row }: Row) => {
        const u = row.original;
        const d = u.deletion;
        if (d && deletionHoldsAccount(d)) {
          // Locked by its deletion: Restore, or run it now. A running one has nothing to do.
          if (!deletionRestorable(d)) return null;
          const target: DeletionTarget = {
            kind: 'user',
            deletionId: d.id,
            name: u.displayName,
            status: d.status,
            purgeAfter: d.purgeAfter,
          };
          return (
            <div className="flex items-center gap-xs">
              <Button size="sm" variant="secondary" onClick={() => deletion.request(target, 'restore')}>
                Restore
              </Button>
              <MoreActionsMenu
                label={`More actions for ${u.displayName}`}
                actions={[
                  {
                    label: d.status === 'failed' ? 'Try again' : 'Delete now',
                    destructive: true,
                    onSelect: () => deletion.request(target, 'runNow'),
                  },
                ]}
              />
            </div>
          );
        }
        if (u.role === 'super_admin') return null;
        return (
          <div className="flex items-center gap-xs">
            {u.suspendedAt ? (
              <Button size="sm" variant="secondary" onClick={() => setPending({ user: u, action: 'reinstate' })}>
                Reactivate
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setPending({ user: u, action: 'suspend' })}>
                Suspend
              </Button>
            )}
            <MoreActionsMenu
              label={`More actions for ${u.displayName}`}
              actions={[{ label: 'Delete…', destructive: true, onSelect: () => setPending({ user: u, action: 'delete' }) }]}
            />
          </div>
        );
      },
    },
  ];

  const who = pending?.user.email ?? pending?.user.username ?? '';
  const pagination = list.data?.pagination;
  return (
    <div className="flex flex-col gap-lg">
      <PageHeader title="Users" description="Everyone with a FinMatrix login. Suspending signs them out everywhere at once." />
      {/* With nothing to show, the table itself says why; with rows, they may be stale. */}
      {list.isError && (list.data?.items ?? []).length > 0 && <ErrorBanner error={list.error} fallback="Users could not be loaded." onRetry={() => list.refetch()} />}
      <DataTable
        columns={columns as never}
        data={list.data?.items ?? []}
        isLoading={list.isLoading}
        error={list.isError ? list.error : undefined}
        onRetry={() => list.refetch()}
        errorFallback="Users could not be loaded."
        toolbar={<SearchInput value={text} onValueChange={setText} placeholder="Name, email, username, phone or company" aria-label="Search users" size="sm" />}
        empty={<p className="p-lg text-body-sm text-text-tertiary">No users found.</p>}
      />
      {pagination && pagination.pages > 1 && (
        <TablePager page={page} totalPages={pagination.pages} total={pagination.total} onPage={(p) => setParams({ ...(q ? { q } : {}), page: String(p) })} />
      )}

      <ConfirmDialog
        open={pending?.action === 'suspend'}
        onOpenChange={(o) => !o && close()}
        title={`Suspend ${pending?.user.displayName ?? ''}?`}
        description="They are signed out everywhere at once and cannot sign in, refresh or reset their password until you reactivate them. Nothing is deleted. We email them the reason."
        confirmLabel="Suspend"
        destructive
        busy={act.isPending}
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => pending && act.mutate(pending)}
      >
        <Textarea label="Reason (audited)" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>

      <ConfirmDialog
        open={pending?.action === 'reinstate'}
        onOpenChange={(o) => !o && close()}
        title={`Reactivate ${pending?.user.displayName ?? ''}?`}
        description="They can sign in again straight away. We email them."
        confirmLabel="Reactivate"
        busy={act.isPending}
        onConfirm={() => pending && act.mutate(pending)}
      />

      <ConfirmDialog
        open={pending?.action === 'delete'}
        onOpenChange={(o) => !o && close()}
        title={`Delete ${pending?.user.displayName ?? ''}?`}
        description={
          pending && testerOnly(pending.user)
            ? 'They only belong to tester companies, so they are deleted now. The login goes and their email and phone become free. This cannot be undone.'
            : 'They are signed out and locked now, and deleted after 30 days; you can restore them until then. Their email can sign up again after that. The only owner of a company cannot be deleted: delete the company instead.'
        }
        confirmLabel={pending && testerOnly(pending.user) ? 'Delete permanently' : 'Schedule deletion'}
        destructive
        busy={act.isPending}
        confirmDisabled={!confirmationMatches(typed, who) || reason.trim().length < 3}
        onConfirm={() => pending && act.mutate(pending)}
      >
        <div className="flex flex-col gap-sm">
          <Textarea label="Reason (audited)" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          <label className="flex items-start gap-sm text-body-sm text-text-primary">
            <input type="checkbox" className="mt-[3px]" checked={allowNewTrial} onChange={(e) => setAllowNewTrial(e.target.checked)} />
            Allow a new free trial for this email and phone
          </label>
          <Input label={`Type ${who} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </div>
      </ConfirmDialog>

      {deletion.dialogs}
    </div>
  );
}

export default UsersPage;
