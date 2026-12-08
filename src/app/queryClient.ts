import { onlineManager, QueryClient } from '@tanstack/react-query';

import { getConnection, isDeviceOffline, subscribeConnection } from '@/networks/network/connectivity';
import { isNotFound, OFFLINE_CODE } from '@/networks/network/networkErrors';

/**
 * Retry a failed query once, as before — but not when the browser is offline:
 * that answer will not change in a second, and the reconnect refetch (below)
 * brings the query back when the connection does. `unless404` also skips a
 * 404, which is final.
 */
export function retryOnce(failureCount: number, error: Error, { unless404 = false } = {}): boolean {
  if (failureCount >= 1) return false;
  if (isDeviceOffline() || (error as { code?: unknown } | null)?.code === OFFLINE_CODE) return false;
  if (unless404 && isNotFound(error)) return false;
  return true;
}

/** retryOnce, skipping a 404 — for a query whose 404 is its answer. */
export const retryOnceUnless404 = (failureCount: number, error: Error) =>
  retryOnce(failureCount, error, { unless404: true });

/**
 * A poll interval only while FinMatrix answers: `ms` online, `false` (no poll)
 * offline. Offline a poll would only fail; the reconnect refetch catches the
 * page up, and the next interval is set from there. For a conditional poll:
 * `refetchInterval: (q) => (busy(q.state.data) ? whileOnline(5_000) : false)`.
 */
export const whileOnline = (ms: number): number | false => (onlineManager.isOnline() ? ms : false);

/** A fixed `refetchInterval` that polls only while FinMatrix answers. */
export const pollWhileOnline = (ms: number) => () => whileOnline(ms);

/**
 * One client for the app.
 *
 * `staleTime: 30_000` — ERP lists do not change second to second, and without
 * it every navigation back to a list refetches, which on a 50-row invoice list
 * is a visible flash.
 *
 * `retry: retryOnce` — the server's failures are mostly deliberate (403 on a
 * capability, 409 on an interrupted approval, 400 on validation). Retrying those
 * three times just delays the message the user needs to read. One retry still
 * covers a dropped request.
 *
 * `refetchOnWindowFocus: false` — an accountant tabs away to a spreadsheet
 * constantly; refetching every return is noise, and on a half-filled form it
 * risks pulling data out from under them.
 *
 * `networkMode: 'always'` — nothing pauses. TanStack's default pauses queries
 * and mutations while the browser is offline: a page then sat in neither
 * loading nor error and fell through to "not found" or "No invoices yet", and a
 * Save stuck on "Saving…" until it fired by itself on reconnect — long after
 * the person had given up and saved again. Now an offline request fails at
 * once (the client refuses to send it) and lands in the page's error state,
 * which says the connection is why; a Save says so in its toast and keeps the
 * form.
 *
 * `refetchOnReconnect: true` — what brings those pages back when the
 * connection returns (see wireQueryConnectivity). TanStack defaults it to off
 * under 'always', so it is set here outright.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: retryOnce,
      refetchOnWindowFocus: false,
      networkMode: 'always',
      // Set outright: TanStack turns it off by default under 'always'.
      refetchOnReconnect: true,
    },
    mutations: {
      networkMode: 'always',
    },
  },
});

let wired = false;

/**
 * Feed TanStack's online state from FinMatrix's own connectivity, where "can't
 * reach FinMatrix" counts as offline too. Its switch back to online refetches
 * every failed or stale query on screen (`refetchOnReconnect`), so a page that
 * failed offline fills in by itself, and polls (pollWhileOnline) resume.
 *
 * Called once from main.tsx, after startConnectivity(): never at import, which
 * the prerender and the tests share.
 */
export function wireQueryConnectivity() {
  if (wired) return;
  wired = true;
  onlineManager.setEventListener((setOnline) => {
    setOnline(getConnection() === 'online');
    return subscribeConnection(() => setOnline(getConnection() === 'online'));
  });
}

/** Tests only: forget the wiring and start online again. */
export function __unwireQueryConnectivityForTests() {
  wired = false;
  onlineManager.setEventListener(() => undefined);
  onlineManager.setOnline(true);
}
