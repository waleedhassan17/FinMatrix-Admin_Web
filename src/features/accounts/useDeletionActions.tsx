// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Restore and Delete now, with their confirmations
// ═══════════════════════════════════════════════════════
// The one place the console restores a scheduled deletion or runs it now, so
// the words are the same on the company page, Users and Deleted accounts.
// See ./deletion for what a scheduled deletion is.

import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { DeletionTarget } from '@/features/accounts/deletion';
import { useSettle } from '@/features/platform/invalidation';
import {
  restoreCompanyDeletion,
  restoreUserDeletion,
  runCompanyDeletionNow,
  runUserDeletionNow,
} from '@/networks/superAdmin/launchAdminNetwork';
import { formatDate } from '@/utils/date';

type Pending = DeletionTarget & { action: 'restore' | 'runNow' };

export function useDeletionActions() {
  const { afterAccountChange } = useSettle();
  const [pending, setPending] = useState<Pending | null>(null);

  const act = useMutation({
    mutationFn: (p: Pending) =>
      p.kind === 'company'
        ? p.action === 'restore'
          ? restoreCompanyDeletion(p.deletionId)
          : runCompanyDeletionNow(p.deletionId)
        : p.action === 'restore'
          ? restoreUserDeletion(p.deletionId)
          : runUserDeletionNow(p.deletionId),
    onSuccess: (result, p) => {
      if (p.action === 'restore') {
        const reactivated = (result as { reactivated?: boolean } | undefined)?.reactivated;
        toast.success(p.kind === 'company' ? 'Company restored' : 'User restored', {
          description:
            reactivated === false
              ? `${p.name} stays suspended: it was suspended before the deletion.`
              : `${p.name} can sign in again.`,
        });
      } else {
        toast.success(p.status === 'failed' ? 'Trying the deletion again' : 'Deleting now', { description: p.name });
      }
      afterAccountChange(p.companyId);
      setPending(null);
    },
    onError: (e: Error, p) =>
      toast.error(p.action === 'restore' ? 'Could not restore it' : 'Could not delete it now', {
        description: e.message,
      }),
  });

  const request = (target: DeletionTarget, action: Pending['action']) => setPending({ ...target, action });
  const close = (open: boolean) => !open && setPending(null);
  const confirm = () => pending && act.mutate(pending);
  const name = pending?.name ?? '';
  const isCompany = pending?.kind === 'company';
  const failed = pending?.status === 'failed';

  const dialogs: ReactNode = (
    <>
      <ConfirmDialog
        open={pending?.action === 'restore'}
        onOpenChange={close}
        title={`Restore ${name}?`}
        description={
          isCompany
            ? 'The deletion is cancelled and nothing is deleted. The owner and their team can sign in again, unless the company was suspended before the deletion. We email the owner.'
            : 'The deletion is cancelled and nothing is deleted. They can sign in again, unless they were suspended before the deletion. We email them.'
        }
        confirmLabel="Restore"
        busy={act.isPending}
        onConfirm={confirm}
      />
      <ConfirmDialog
        open={pending?.action === 'runNow'}
        onOpenChange={close}
        title={failed ? `Try deleting ${name} again?` : `Delete ${name} now?`}
        description={
          failed
            ? 'The deletion runs again now. It cannot be undone once it finishes.'
            : `It is deleted within a minute instead of on ${formatDate(pending?.purgeAfter)}. This cannot be undone${
                isCompany ? '. A final backup is kept for 30 days when it has posted books' : ''
              }.`
        }
        confirmLabel={failed ? 'Try again' : 'Delete now'}
        destructive
        busy={act.isPending}
        onConfirm={confirm}
      />
    </>
  );

  return { request, dialogs, busy: act.isPending };
}
