import type { Connection } from '@/networks/network/connectivity';

/** Wait this long before showing the strip: a network handover blips. */
export const SHOW_DELAY_MS = 800;
/** How long "Back online" stays before the strip goes. */
export const RESTORED_MS = 2_000;

export type Shown = 'hidden' | 'offline' | 'unreachable' | 'restored';

/** What the strip shows for a connection, given what it showed before. */
export const nextShown = (connection: Connection, prev: Shown): Shown => {
  if (connection === 'offline') return 'offline';
  if (connection === 'unreachable') return 'unreachable';
  return prev === 'offline' || prev === 'unreachable' ? 'restored' : prev;
};
