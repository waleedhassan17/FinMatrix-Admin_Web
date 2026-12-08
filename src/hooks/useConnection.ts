// ═══════════════════════════════════════════════════════
// FinMatrix Admin — connection hooks (React side of networks/network/connectivity.ts)
// ═══════════════════════════════════════════════════════

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import {
  getConnection,
  onReconnect,
  subscribeConnection,
  type Connection,
} from '@/networks/network/connectivity';

/** 'online' | 'offline' | 'unreachable', re-rendering when it changes. */
export const useConnection = (): Connection =>
  useSyncExternalStore(subscribeConnection, getConnection, () => 'online');

/**
 * Run `fn` each time the connection comes back. Queries refetch by themselves
 * (TanStack's onlineManager follows the same connection); this is for the
 * rest: a sign-in notice to clear, a boot check to repeat, a route to reload.
 */
export const useOnReconnect = (fn: () => void) => {
  // The latest `fn`, kept in a ref so the subscription is made once and still
  // calls the current closure (updated after render, never during it).
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  useEffect(() => onReconnect(() => latest.current()), []);
};
