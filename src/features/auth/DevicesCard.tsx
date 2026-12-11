import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { ErrorBanner } from '@/components/layout/PageState';
import { Button } from '@/components/ui/Button';
import { Card, SectionHeader } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Skeleton } from '@/components/ui/Skeleton';
import { detailLine, deviceIcon, signedInLabel } from '@/features/auth/sessionDisplay';
import type { SignedInDevice } from '@/models/session';
import { getSessions, signOutOtherSessions, signOutSession } from '@/networks/auth/sessionsNetwork';
import type { ApiError } from '@/networks/network/apiHelpers';

const SESSIONS_KEY = ['auth', 'sessions'] as const;

const errorText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Please try again.');

/** A server from before the list answers 404: the card stays out of the way. */
const predatesList = (e: unknown) => (e as ApiError | null)?.status === 404;

function Row({
  icon: Icon,
  title,
  pill,
  lines,
  action,
}: {
  icon: LucideIcon;
  title: string;
  pill?: string;
  lines: string[];
  action?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-md py-sm">
      <div className="flex min-w-0 flex-1 items-start gap-sm">
        <Icon className="mt-[2px] size-4 shrink-0 text-text-secondary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-xs text-label-md text-text-primary">
            <span className="break-words">{title}</span>
            {pill && (
              <span className="rounded-full bg-neutral-100 px-sm py-[2px] text-label-sm text-text-secondary">
                {pill}
              </span>
            )}
          </p>
          {lines.filter(Boolean).map((line, i) => (
            <p
              key={i}
              className={i === 0 ? 'text-body-sm text-text-secondary' : 'text-caption text-text-tertiary'}
            >
              {line}
            </p>
          ))}
        </div>
      </div>
      {action}
    </li>
  );
}

/**
 * Where this account is signed in: the console in each browser, and the
 * FinMatrix app or web if the same login uses them. Any other device signs
 * out from here, one at a time or all at once, and is refused on its very
 * next request. This browser signs out with Sign out below.
 */
export function DevicesCard() {
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: getSessions,
    retry: (count, e) => !predatesList(e) && count < 2,
  });
  const [target, setTarget] = useState<SignedInDevice | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);

  const revoke = useMutation({
    mutationFn: (s: SignedInDevice) => signOutSession(s.id),
    // The row goes at once; a failure puts the list back as it was.
    onMutate: async (s) => {
      await queryClient.cancelQueries({ queryKey: SESSIONS_KEY });
      const before = queryClient.getQueryData<SignedInDevice[]>(SESSIONS_KEY);
      queryClient.setQueryData<SignedInDevice[]>(SESSIONS_KEY, (list) =>
        list?.filter((row) => row.id !== s.id),
      );
      return { before };
    },
    onError: (e, s, ctx) => {
      if (ctx?.before) queryClient.setQueryData(SESSIONS_KEY, ctx.before);
      toast.error(`Couldn't sign out of ${s.deviceName}`, { description: errorText(e) });
    },
    onSuccess: (_r, s) => {
      toast.success(`Signed out of ${s.deviceName}`);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });

  const others = useMutation({
    mutationFn: signOutOtherSessions,
    onSuccess: () => {
      queryClient.setQueryData<SignedInDevice[]>(SESSIONS_KEY, (list) =>
        list?.filter((row) => row.current),
      );
      setOthersOpen(false);
      toast.success('Signed out of all other devices');
    },
    onError: (e) => {
      setOthersOpen(false);
      toast.error("Couldn't sign out of the other devices", { description: errorText(e) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: SESSIONS_KEY }),
  });

  // Nothing to show against a server without the list.
  if (sessions.isError && predatesList(sessions.error)) return null;

  const list = sessions.data ?? [];
  const elsewhere = list.filter((s) => !s.current);

  let body: ReactNode;
  if (sessions.isPending) {
    body = (
      <ul className="divide-y divide-border-light" aria-busy="true">
        {[0, 1].map((i) => (
          <li key={i} className="space-y-xs py-sm" aria-hidden="true">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56" />
          </li>
        ))}
      </ul>
    );
  } else if (sessions.isError) {
    body = (
      <ErrorBanner
        error={sessions.error}
        fallback="Your devices could not be loaded."
        onRetry={() => void sessions.refetch()}
      />
    );
  } else {
    body = (
      <ul className="divide-y divide-border-light">
        {list.map((s) => (
          <Row
            key={s.id}
            icon={deviceIcon(s)}
            title={s.deviceName}
            pill={s.current ? 'This browser' : undefined}
            lines={[detailLine(s), signedInLabel(s)]}
            action={
              s.current ? undefined : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setTarget(s)}
                  aria-label={`Sign out of ${s.deviceName}`}
                >
                  Sign out
                </Button>
              )
            }
          />
        ))}
        {elsewhere.length === 0 && (
          <li className="py-sm text-body-sm text-text-secondary">
            No other devices. You’re only signed in here.
          </li>
        )}
      </ul>
    );
  }

  return (
    <Card className="p-lg">
      <SectionHeader
        title="Signed-in devices"
        right={
          elsewhere.length >= 2 ? (
            <Button variant="secondary" size="sm" onClick={() => setOthersOpen(true)}>
              Sign out others
            </Button>
          ) : undefined
        }
      />
      <p className="mt-xs text-body-sm text-text-secondary">
        Where you’re signed in. Sign out of any device you don’t recognise.
      </p>
      <div className="mt-sm">{body}</div>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title={target ? `Sign out of ${target.deviceName}?` : 'Sign out?'}
        description="FinMatrix on that device goes back to the sign-in screen straight away."
        confirmLabel="Sign out"
        destructive
        onConfirm={() => {
          if (target) revoke.mutate(target);
          setTarget(null);
        }}
      />

      <ConfirmDialog
        open={othersOpen}
        onOpenChange={(open) => {
          if (!others.isPending) setOthersOpen(open);
        }}
        title="Sign out of all other devices?"
        description={`FinMatrix signs out on ${elsewhere.length} other devices. You stay signed in on this browser.`}
        confirmLabel="Sign out others"
        destructive
        busy={others.isPending}
        onConfirm={() => others.mutate()}
      />
    </Card>
  );
}
