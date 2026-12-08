import { useConnection } from '@/hooks/useConnection';
import type { Connection } from '@/networks/network/connectivity';
import { isConnectivityError, OFFLINE_CODE } from '@/networks/network/networkErrors';

/**
 * Whether a failed load failed because of the connection, and which way:
 * the browser is offline, or FinMatrix isn't answering. Null for a real
 * refusal (a 404, a validation error), which keeps its own words.
 *
 * The offline and unreachable words promise the page loads by itself, which
 * the reconnect refetch keeps only while the connection is down. So a
 * request that got no answer while FinMatrix still answers its health check
 * (one slow report timing out, one dropped reply) is null too: no reconnect
 * is coming to reload it, and the page's own words and Try again say so.
 */
export function connectionProblem(
  error: unknown,
  connection: Connection,
): 'offline' | 'unreachable' | null {
  if (!isConnectivityError(error)) return null;
  if (connection === 'offline') return 'offline';
  if (connection === 'unreachable') return 'unreachable';
  // Refused offline a moment ago; the reconnect refetch is replacing it.
  return (error as { code?: unknown })?.code === OFFLINE_CODE ? 'offline' : null;
}

/** connectionProblem for a component, live: null while `error` is undefined. */
export function useConnectionProblem(error: unknown): 'offline' | 'unreachable' | null {
  const connection = useConnection();
  return error === undefined || error === null ? null : connectionProblem(error, connection);
}
