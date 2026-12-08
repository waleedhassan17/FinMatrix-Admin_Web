// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Connectivity (is the browser online, and is FinMatrix answering?)
// ═══════════════════════════════════════════════════════
// One source of truth for the connection, read by the axios client (to fail
// fast and to word its errors), TanStack Query's onlineManager (to refetch on
// reconnect), the top strip, the session gate and the pages' offline states.
// The web twin of the app's services/connectivity.ts.
//
// A plain module rather than Redux: the axios client must read it, and the
// client cannot import the store.
//
// Two signals make the state:
//   • the BROWSER — `navigator.onLine` and its online/offline events. `false`
//     is definitive (no network at all), so requests are refused at once
//     instead of waiting out the 30 s timeout. `true` only means "some
//     network", so it is never trusted alone.
//   • the API — did FinMatrix answer? A request that got no answer (or a
//     502/503/504 from the proxy) triggers a probe of GET /health; only a
//     failed probe marks the API unreachable, so one slow report timing out
//     never flashes a false alarm.
//
//   online       network up and FinMatrix answering
//   offline      no network (or it has just come back and nothing answered yet)
//   unreachable  the network works but FinMatrix isn't answering
//
// While not online, /health is probed with backoff (2 s → 30 s) while the tab
// is visible. Nothing starts at import: the landing page and the prerender run
// this module in Node, and tests stub `fetch`.

export type Connection = 'online' | 'offline' | 'unreachable';

/** Backoff between /health probes while not online; the last value repeats. */
export const PROBE_DELAYS_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
/** A probe that has not answered by then counts as failed. */
export const PROBE_TIMEOUT_MS = 8_000;

// ─── State ──────────────────────────────────────────────
let browserOnline = true;
let apiReachable = true;
/** Why the API was last marked unreachable: the network dropped, or a probe failed. */
let lostBecause: 'device' | 'api' | null = null;
let connection: Connection = 'online';

let healthUrl: string | null = null;
let started = false;
let visible = true;

let probeTimer: ReturnType<typeof setTimeout> | null = null;
let probeAttempt = 0;
let probeInFlight: Promise<boolean> | null = null;

const listeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

const hasWindow = () => typeof window !== 'undefined';

// ─── Derivation ─────────────────────────────────────────
const derive = (): Connection => {
  if (!browserOnline) return 'offline';
  if (!apiReachable) {
    // The network has just come back but nothing has answered yet: keep
    // saying "offline" until the probe settles, rather than refetching every
    // page while DHCP and DNS are still coming up.
    return lostBecause === 'device' ? 'offline' : 'unreachable';
  }
  return 'online';
};

const recompute = () => {
  const next = derive();
  if (next === connection) return;
  const wasOnline = connection === 'online';
  connection = next;
  listeners.forEach((l) => l());
  if (next === 'online' && !wasOnline) {
    stopProbing();
    reconnectListeners.forEach((l) => l());
  } else if (next !== 'online') {
    scheduleProbe();
  }
};

// ─── Probe ──────────────────────────────────────────────
const stopProbing = () => {
  if (probeTimer) clearTimeout(probeTimer);
  probeTimer = null;
  probeAttempt = 0;
};

/** One GET /health. true when FinMatrix answered 2xx. */
const probeOnce = async (): Promise<boolean> => {
  if (!healthUrl || typeof fetch !== 'function') return true;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(healthUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Probe now (single-flight) and fold the answer into the state. Resolves to
 * whether FinMatrix answered.
 */
export const probeNow = (): Promise<boolean> => {
  if (probeInFlight) return probeInFlight;
  probeInFlight = probeOnce()
    .then((ok) => {
      if (ok) {
        apiReachable = true;
        lostBecause = null;
      } else if (browserOnline) {
        apiReachable = false;
        lostBecause = 'api';
      }
      recompute();
      // Still not online: book the next try, further out (unless the state
      // change above already booked it).
      if (!ok && connection !== 'online') scheduleProbe();
      return ok;
    })
    .finally(() => {
      probeInFlight = null;
    });
  return probeInFlight;
};

const scheduleProbe = () => {
  // Nothing to probe with no network (the online event says when it
  // returns), and nothing spent while the tab is hidden.
  if (!started || !browserOnline || !visible) return;
  if (probeTimer) return;
  const delay = PROBE_DELAYS_MS[Math.min(probeAttempt, PROBE_DELAYS_MS.length - 1)];
  probeAttempt += 1;
  probeTimer = setTimeout(() => {
    probeTimer = null;
    void probeNow();
  }, delay);
};

// ─── Inputs ─────────────────────────────────────────────
const onOffline = () => {
  browserOnline = false;
  // Nothing can reach FinMatrix now; remember why, so its return is
  // confirmed by a probe before the strip says "Back online".
  apiReachable = false;
  lostBecause = 'device';
  stopProbing();
  recompute();
};

const onOnline = () => {
  browserOnline = true;
  recompute();
  probeAttempt = 0;
  void probeNow();
};

const onVisibility = () => {
  const wasVisible = visible;
  visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  if (visible && !wasVisible) {
    resync();
  } else if (!visible) {
    stopProbing();
  }
};

/** Re-read the browser and, if not online, ask FinMatrix straight away. */
const resync = () => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (browserOnline) onOffline();
    return;
  }
  if (!browserOnline) {
    onOnline();
    return;
  }
  if (connection !== 'online') {
    probeAttempt = 0;
    void probeNow();
  }
};

/** Point the probe at the API. Called by the axios client with its base URL. */
export const setHealthUrl = (url: string) => {
  healthUrl = url;
};

/** Start listening. Idempotent; main.tsx calls it once. */
export const startConnectivity = () => {
  if (started || !hasWindow()) return;
  started = true;
  visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  // A tab restored from the back/forward cache missed every event.
  window.addEventListener('pageshow', resync);
  document.addEventListener('visibilitychange', onVisibility);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) onOffline();
};

/** Stop listening (tests). */
export const stopConnectivity = () => {
  if (hasWindow()) {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('pageshow', resync);
    document.removeEventListener('visibilitychange', onVisibility);
  }
  started = false;
  stopProbing();
};

/**
 * A request got an answer: FinMatrix is reachable. Cheap; the axios client
 * calls it on every response.
 */
export const reportApiOk = () => {
  if (apiReachable && lostBecause === null) return;
  // An answer while the browser says offline is stale news; wait for online.
  if (!browserOnline) return;
  apiReachable = true;
  lostBecause = null;
  recompute();
};

/**
 * A request got no answer (or a 502/503/504). Confirm with a probe before
 * telling anyone: one slow request is not an outage.
 */
export const reportApiUnreachable = () => {
  if (!browserOnline || !started) return;
  void probeNow();
};

/** "Try again" on the strip or an offline state: ask now. */
export const retryNow = (): Promise<boolean> => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (browserOnline) onOffline();
    return Promise.resolve(false);
  }
  if (!browserOnline) browserOnline = true;
  probeAttempt = 0;
  return probeNow();
};

// ─── Reads ──────────────────────────────────────────────
export const getConnection = (): Connection => connection;
export const isOnline = (): boolean => connection === 'online';
/**
 * No network at all — the one case where a request is refused before it is
 * sent. Read live, so it holds before start() and in a tab restored from the
 * back/forward cache.
 */
export const isDeviceOffline = (): boolean =>
  !browserOnline || (typeof navigator !== 'undefined' && navigator.onLine === false);
/** For wording a failed request: true when the browser's own connection is the likely cause. */
export const looksOffline = (): boolean => connection === 'offline' || isDeviceOffline();

/** Change listener (useSyncExternalStore-compatible). */
export const subscribeConnection = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Fires once each time the connection comes back (not online → online). */
export const onReconnect = (listener: () => void): (() => void) => {
  reconnectListeners.add(listener);
  return () => {
    reconnectListeners.delete(listener);
  };
};

/** Test-only: back to the initial state. */
export const __resetConnectivityForTests = () => {
  stopConnectivity();
  browserOnline = true;
  apiReachable = true;
  lostBecause = null;
  connection = 'online';
  probeInFlight = null;
  visible = true;
  healthUrl = null;
  listeners.clear();
  reconnectListeners.clear();
};
