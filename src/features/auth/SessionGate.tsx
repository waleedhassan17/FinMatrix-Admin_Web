// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Session boot and route guards
// ═══════════════════════════════════════════════════════
// The customer site's guards are the exact inverse of these: theirs refuse
// super_admin at four separate points, and a pasted RequireRouteAccess would
// bounce the only role this console serves. So they are written fresh.
//
// There is also far less to gate. A platform administrator has no company, so
// none of the tenant gates — email verification, company status, plan, tier —
// mean anything here. Signed in as a platform admin, or signed out.

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CloudOff, LogOut, RotateCw, WifiOff } from 'lucide-react';
import { Navigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';

import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { CONNECTION } from '@/config/connectionStrings';
import { isSessionRefusal } from '@/features/auth/bootOutcome';
import { useSignOut } from '@/features/auth/useSignOut';
import { useConnection, useOnReconnect } from '@/hooks/useConnection';
import { AuthError, authMe } from '@/networks/auth/authNetwork';
import { ApiError } from '@/networks/network/apiHelpers';
import { isDeviceOffline, retryNow } from '@/networks/network/connectivity';
import { OFFLINE_CODE } from '@/networks/network/networkErrors';
import { setAnonymous, setIdentity, signOut } from '@/store/authSlice';
import { selectAuthStatus } from '@/store/authSlice';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { setSessionExpiredHandler } from '@/utils/authEvents';
import { clearTokens, hasSession } from '@/utils/storage';

function BootSplash() {
  return (
    <div
      className="flex min-h-[calc(100vh-var(--connection-strip-h))] items-center justify-center bg-background"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-md">
        <Spinner />
        <p className="text-body-sm text-text-secondary">Loading the console…</p>
      </div>
    </div>
  );
}

export function SessionGate({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectAuthStatus);
  const queryClient = useQueryClient();
  const booted = useRef(false);
  const inFlight = useRef(false);
  // The boot check failed without FinMatrix refusing the session: why, and
  // how many times in a row (which also re-arms the retry timer each time).
  const [bootFailure, setBootFailure] = useState<{ error: unknown; count: number } | null>(null);

  // Only a refusal signs out: the interceptor ended the session (its refresh
  // was refused), FinMatrix answered with a final 4xx, or the token is not a
  // platform administrator's (WRONG_APP). Anything else — offline, a timeout,
  // a 5xx, a 429 while the API restarts — keeps the tokens and shows the boot
  // screen, which retries by itself. This used to sign out on any failure.
  const check = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    // authMe refuses a non-super_admin, so a token left by a tenant build on
    // this origin lands here rather than inside the console.
    authMe({ timeout: BOOT_TIMEOUT_MS })
      .then((identity) => {
        setBootFailure(null);
        dispatch(setIdentity(identity));
      })
      .catch((e: unknown) => {
        if (!hasSession() || e instanceof AuthError || isSessionRefusal(e)) {
          clearTokens();
          setBootFailure(null);
          dispatch(setAnonymous());
          return;
        }
        setBootFailure((prev) => ({ error: e, count: (prev?.count ?? 0) + 1 }));
      })
      .finally(() => {
        inFlight.current = false;
      });
  }, [dispatch]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;

    if (!hasSession()) {
      dispatch(setAnonymous());
      return;
    }
    check();
  }, [dispatch, check]);

  // Boot retries: at once when the connection comes back, and on a timer
  // meanwhile (5 s, then every 15 s).
  const waiting = status === 'unknown' && bootFailure !== null;
  const failures = bootFailure?.count ?? 0;
  useOnReconnect(() => {
    if (waiting) check();
  });
  useEffect(() => {
    if (failures === 0) return undefined;
    const delay = BOOT_RETRY_MS[Math.min(failures - 1, BOOT_RETRY_MS.length - 1)];
    const t = setTimeout(() => {
      // Offline, a check would only fail at once; the reconnect brings it.
      if (!isDeviceOffline()) check();
    }, delay);
    return () => clearTimeout(t);
  }, [failures, check]);

  // The axios client cannot import the store, so it emits and this listens.
  useEffect(() => {
    setSessionExpiredHandler(() => {
      dispatch(signOut());
      queryClient.clear();
      toast.error('Your session expired. Please sign in again.');
    });
    return () => setSessionExpiredHandler(null);
  }, [dispatch, queryClient]);

  if (status === 'unknown') {
    return waiting ? <BootConnection error={bootFailure.error} onRetry={check} /> : <BootSplash />;
  }
  return <>{children}</>;
}

/** How long the boot check waits for /auth/me before calling it unanswered. */
const BOOT_TIMEOUT_MS = 10_000;
/** Retries of a failed boot check: 5 s, then every 15 s. */
const BOOT_RETRY_MS = [5_000, 15_000];

/**
 * Opening the console with a session it could not check: still signed in, and
 * it opens by itself when the connection is back. Try again asks now; Sign out
 * is there for someone who would rather leave.
 */
function BootConnection({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const connection = useConnection();
  const signOutNow = useSignOut();
  const [checking, setChecking] = useState(false);
  const offline =
    connection === 'offline' ||
    (connection === 'online' && (error as { code?: unknown } | null)?.code === OFFLINE_CODE);
  const Icon = offline ? WifiOff : CloudOff;

  const tryAgain = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await retryNow();
      onRetry();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-var(--connection-strip-h))] items-center justify-center bg-background px-lg">
      <div role="status" className="flex w-full max-w-[28rem] flex-col items-center text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-neutral-100 text-text-secondary">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <p className="mt-md text-h4 text-text-primary">
          {offline ? CONNECTION.offlineTitle : CONNECTION.unreachableTitle}
        </p>
        <p className="mt-xxs text-body-sm text-text-secondary">
          {offline ? CONNECTION.bootOfflineBody : CONNECTION.bootUnreachableBody}
        </p>
        {error instanceof ApiError && error.status && error.status >= 500 && !offline ? (
          <p className="mt-xxs text-caption text-text-tertiary">{error.message}</p>
        ) : null}
        <div className="mt-lg flex flex-wrap justify-center gap-xs">
          <Button size="sm" onClick={() => void tryAgain()} disabled={checking}>
            <RotateCw className="size-4" aria-hidden="true" />
            {checking ? CONNECTION.checking : CONNECTION.tryAgain}
          </Button>
          <Button size="sm" variant="secondary" onClick={signOutNow}>
            <LogOut className="size-4" aria-hidden="true" />
            {CONNECTION.bootSignOut}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The console's only guard. It does not check the role: authLogin and authMe
 * both refuse anything that is not a platform administrator before identity
 * ever reaches Redux, so "authenticated" here already means "super_admin".
 */
export function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const status = useAppSelector(selectAuthStatus);
  const location = useLocation();
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <>{children}</>;
}

export function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const status = useAppSelector(selectAuthStatus);
  if (status === 'authenticated') return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}
