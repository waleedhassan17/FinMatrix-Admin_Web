// ═══════════════════════════════════════════════════════
// FinMatrix Admin — API Infrastructure
// ═══════════════════════════════════════════════════════
// Ported from the customer site, which ported it from the app. The refresh
// choreography, the error extractors and the ApiError class are kept
// behaviourally identical so all three clients fail the same way — including
// a bad connection: only FinMatrix refusing the session signs out.
//
// Two things the tenant clients need and this one does not:
//   - the x-company-id header. A platform admin has no company; the server
//     scopes by JWT regardless.
//   - the COMPANY_NOT_ACTIVE bridge. That 403 cannot be raised for an account
//     with no company, so there is nothing to re-check.

import axios, {
  AxiosError,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';

import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setTokens,
} from '@/utils/storage';
import { emitSessionExpired, isIntentionalSignOut } from '@/utils/authEvents';
import {
  isDeviceOffline,
  reportApiOk,
  reportApiUnreachable,
  setHealthUrl,
} from './connectivity';
import {
  connectivityCodeFor,
  connectivityMessage,
  isConnectivityError,
  KEY_REUSED_CODE,
  KEY_REUSED_MESSAGE,
  offlineRequestError,
  SAVE_IN_PROGRESS_CODE,
  SAVE_IN_PROGRESS_MESSAGE,
  SESSION_EXPIRED_CODE,
  UNREACHABLE_CODE,
  UNREACHABLE_MESSAGE,
} from './networkErrors';
import { ADMIN_WEB_DEVICE } from '@/networks/auth/clientDevice';

// ★ BACKEND BASE URL ★
// Production by default so a normal build is unchanged. Override to run
// against a backend you are still working on:
//
//   VITE_API_URL=http://localhost:3000/api/v1 npm run dev
//
export const API_BASE_URL =
  import.meta.env.VITE_API_URL?.trim() ||
  'https://finmatrix-api.duckdns.org/api/v1';

// The connection monitor asks this public, unthrottled liveness route whether
// FinMatrix is answering (networks/network/connectivity.ts). Only a string is
// set here; nothing is fetched until the monitor is started.
setHealthUrl(`${API_BASE_URL}/health`);

// Re-exported so domain network files import everything from one module,
// matching the app's convention.
export { clearTokens, getAccessToken, getRefreshToken, setTokens };

// ─── Axios instance ─────────────────────────────────
export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

// ─── Request interceptor ────────────────────────────
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // No network at all: say so now instead of after the 30 s timeout. The
    // error looks like an unanswered request, so every caller treats it as
    // one, and its message says what to do.
    if (isDeviceOffline()) {
      return Promise.reject(offlineRequestError(config));
    }
    const token = getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// ─── Response interceptor (401 refresh) ─────────────
// Single-flight: the first 401 refreshes, every concurrent 401 queues and is
// replayed with the new token. Without the queue, five parallel list requests
// would fire five refreshes, and since refresh ROTATES the token server-side,
// four of them would be rejected and log the user out.
//
// Tabs share the tokens (localStorage), so tabs also take turns: the refresh
// runs under a Web Lock where the browser has one, and a tab that finds a
// newer pair than the one its request used adopts it instead of refreshing
// again. Without that, two tabs renewing at once spent the same refresh token
// and the loser signed both out.
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: unknown) => void;
}> = [];

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error || token === null) {
      reject(error);
    } else {
      resolve(token);
    }
  });
  failedQueue = [];
};

/** How long the refresh call may take before it counts as unanswered. */
export const REFRESH_TIMEOUT_MS = 15_000;
/** How long a tab waits for another tab's refresh before giving up on this try. */
const REFRESH_LOCK_WAIT_MS = 20_000;
const REFRESH_LOCK_NAME = 'finmatrix-token-refresh';

/**
 * 'refused': FinMatrix says the session is over. 'unreachable': FinMatrix did
 * not answer. 'failed': it answered with neither a new pair nor a refusal (a
 * 500, a 429). The tokens are untouched in the last two; `error` says what
 * happened. `led` is true for the one caller that ran the refresh, so only it
 * ends the session on a refusal.
 */
type RefreshOutcome = 'ok' | 'refused' | 'unreachable' | 'failed';
interface RefreshResult {
  outcome: RefreshOutcome;
  token?: string;
  error?: unknown;
  led?: boolean;
}

/** The refusal a request gets when there is no session left to renew. */
const refusal = (message: string): ApiError =>
  Object.assign(new ApiError('Your session expired. Please sign in again.', SESSION_EXPIRED_CODE, 401), {
    refreshRefused: true,
    reason: message,
  });

/**
 * FinMatrix's own error body, `{ success: false, error: { code } }`. A Wi-Fi
 * sign-in page, a proxy or a carrier's page never sends one.
 */
const isFinMatrixError = (data: unknown): boolean =>
  typeof (data as { error?: { code?: unknown } } | null)?.error?.code === 'string';

/**
 * A refresh FinMatrix REFUSED (the session is over) versus one that never got
 * an answer, or got one from something other than FinMatrix. Only FinMatrix
 * saying no may end the session: a 400/401/403 in its own error body. The
 * same statuses from a captive portal or a proxy used to sign people out.
 */
const refusedRefresh = (e: unknown): boolean => {
  if ((e as { refreshRefused?: boolean } | null)?.refreshRefused) return true;
  if (!axios.isAxiosError(e)) return false;
  const status = e.response?.status;
  return (status === 400 || status === 401 || status === 403) && isFinMatrixError(e.response?.data);
};

/** Marks the error every caller gets when FinMatrix ended the session (bootOutcome.ts reads it). */
const markSessionEnded = (e: unknown): void => {
  if (e && typeof e === 'object') Object.assign(e, { sessionEnded: true });
};

/**
 * An answer to the refresh that carried no tokens. FinMatrix never answers
 * that way; a Wi-Fi sign-in page answers 200 with its own HTML. The request
 * may never have reached FinMatrix, so the session is kept.
 */
const notFromFinMatrix = (): ApiError => new ApiError(UNREACHABLE_MESSAGE, UNREACHABLE_CODE);

const failedRefresh = (e: unknown): RefreshResult => {
  if (refusedRefresh(e)) return { outcome: 'refused', error: e };
  if (isConnectivityError(e)) return { outcome: 'unreachable', error: e };
  return { outcome: 'failed', error: e };
};

/** Run `fn` while holding the cross-tab refresh lock, when the browser has Web Locks. */
const withRefreshLock = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks?.request) return fn();
  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(REFRESH_LOCK_WAIT_MS)
      : undefined;
  return locks.request(REFRESH_LOCK_NAME, signal ? { signal } : {}, fn) as Promise<T>;
};

/**
 * A refusal of a token another tab has already rotated is not the end of the
 * session: that tab saved the new pair, so use it.
 */
const adoptOrRefuse = (sentRefresh: string, error: unknown): RefreshResult => {
  const storedRefresh = getRefreshToken();
  const storedAccess = getAccessToken();
  if (storedRefresh && storedAccess && storedRefresh !== sentRefresh) {
    return { outcome: 'ok', token: storedAccess };
  }
  return { outcome: 'refused', error };
};

/** The refresh itself, run under the lock. */
const runRefresh = async (sentAccess: string | null | undefined): Promise<RefreshResult> => {
  // Another tab renewed while this request was out (or while this tab waited
  // for the lock): its pair is already in storage.
  const storedAccess = getAccessToken();
  if (sentAccess !== undefined && storedAccess && storedAccess !== sentAccess) {
    return { outcome: 'ok', token: storedAccess };
  }
  const refreshToken = getRefreshToken();
  if (!refreshToken) return { outcome: 'refused', error: refusal('No refresh token') };
  if (isDeviceOffline()) return { outcome: 'unreachable', error: offlineRequestError({}) };
  try {
    // Deliberately a bare axios call, not `api` — routing this through the
    // instance would re-enter the response interceptor on failure.
    const { data } = await axios.post(
      `${API_BASE_URL}/auth/refresh-token`,
      // Keeps this browser's row in "Signed-in devices" current (an older server drops it).
      { refreshToken, device: ADMIN_WEB_DEVICE },
      { timeout: REFRESH_TIMEOUT_MS },
    );
    const pair = (data?.data ?? data) as { accessToken?: string; refreshToken?: string } | undefined;
    if (!pair?.accessToken || !pair.refreshToken) {
      // Not FinMatrix's answer (a Wi-Fi sign-in page): another tab's pair if
      // there is one, else keep the session and say FinMatrix is unreachable.
      const adopted = adoptOrRefuse(refreshToken, null);
      if (adopted.outcome === 'ok') return adopted;
      reportApiUnreachable();
      return { outcome: 'unreachable', error: notFromFinMatrix() };
    }
    reportApiOk();
    setTokens(pair.accessToken, pair.refreshToken);
    return { outcome: 'ok', token: pair.accessToken };
  } catch (e) {
    if (refusedRefresh(e)) {
      reportApiOk();
      return adoptOrRefuse(refreshToken, e);
    }
    const result = failedRefresh(e);
    if (result.outcome === 'unreachable') reportApiUnreachable();
    else if (axios.isAxiosError(e) && e.response) reportApiOk();
    return result;
  }
};

/**
 * Swap the refresh token for a new pair, once for every caller waiting on it.
 *
 * `sentAccess` is the access token the failed request carried: when storage
 * already holds a different one, another tab has renewed, and that pair is
 * used instead of refreshing again. Pass undefined to renew regardless (the
 * company-created and company-approved moments).
 */
const refreshTokens = async (sentAccess?: string | null): Promise<RefreshResult> => {
  if (isRefreshing) {
    try {
      const token = await new Promise<string>((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      });
      return { outcome: 'ok', token };
    } catch (e) {
      return failedRefresh(e);
    }
  }

  // The lock is taken before the first await: taken later, a 401 arriving
  // meanwhile started a second refresh with the same token, and rotation
  // refused one of them.
  isRefreshing = true;
  try {
    let result: RefreshResult;
    try {
      result = await withRefreshLock(() => runRefresh(sentAccess));
    } catch (e) {
      // The lock wait timed out (another tab hung): not this session's fault.
      result = { outcome: 'failed', error: e };
    }
    if (result.outcome === 'refused') markSessionEnded(result.error);
    if (result.outcome === 'ok' && result.token) processQueue(null, result.token);
    else processQueue(result.error ?? new Error('Refresh failed'), null);
    return { ...result, led: true };
  } finally {
    isRefreshing = false;
  }
};

/** End the session after a refusal. */
const endSession = (url: string) => {
  clearTokens();
  // Skipped for sign-out itself: that flow already resets state, and a
  // "Session expired" toast would be wrong during an intentional exit.
  if (!url.includes('/auth/signout') && !url.includes('/auth/logout')) {
    emitSessionExpired();
  }
};

/** The access token a request was sent with, from its Authorization header. */
const bearerOf = (config: InternalAxiosRequestConfig | undefined): string | null => {
  const header = config?.headers?.Authorization;
  return typeof header === 'string' ? header.replace(/^Bearer\s+/i, '') : null;
};

/**
 * Swap the refresh token for a new pair now, sharing the interceptor's
 * single-flight lock. True when the session holds a fresh pair.
 */
export const refreshSessionTokens = async (): Promise<boolean> =>
  (await refreshTokens()).outcome === 'ok';

/** Answered requests mean FinMatrix is reachable; unanswered ones get checked. */
const reportOutcome = (error: AxiosError | null) => {
  if (!error) {
    reportApiOk();
    return;
  }
  // Refused before sending (offline) or cancelled by the page: says nothing
  // about FinMatrix.
  if (error.code === 'ERR_OFFLINE' || error.code === 'ERR_CANCELED') return;
  if (isConnectivityError(error)) reportApiUnreachable();
  else if (error.response) reportApiOk();
};

api.interceptors.response.use(
  (response) => {
    reportOutcome(null);
    return response;
  },
  async (error: AxiosError) => {
    reportOutcome(error);
    const originalRequest = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined;

    const url = originalRequest?.url ?? '';
    // A 401 on an auth route IS the real error — never try to refresh past it.
    //
    // The public price list is here for a different reason: it is fetched by the
    // LANDING PAGE, by visitors who are not signed in. The request interceptor
    // still attaches whatever stale token is sitting in localStorage, so without
    // this a 401 there would start a refresh and, on failure, clearTokens() —
    // silently signing someone out for the crime of reading the homepage.
    const isAuthRoute =
      url.includes('/auth/signin') ||
      url.includes('/auth/signup') ||
      url.includes('/auth/refresh-token');

    // A suspended account, or sessions revoked by FinMatrix: no refresh can
    // help, so sign out now and say why (SessionGate shows the message).
    if (error.response?.status === 401 && !isAuthRoute) {
      const code401 = extractErrorCode(error);
      if (code401 === 'ACCOUNT_SUSPENDED' || code401 === 'SESSION_REVOKED') {
        clearTokens();
        emitSessionExpired();
        markSessionEnded(error);
        return Promise.reject(error);
      }
    }

    // The user just signed out on purpose: a 401 on a request that was still
    // in flight is expected. Refreshing would fail (the refresh token was
    // revoked) and, worse, a late failure could clear the tokens of a sign-in
    // made seconds later.
    if (error.response?.status === 401 && !isAuthRoute && isIntentionalSignOut()) {
      return Promise.reject(error);
    }

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthRoute
    ) {
      originalRequest._retry = true;
      const { outcome, token, error: refreshError, led } = await refreshTokens(
        bearerOf(originalRequest),
      );
      if (outcome === 'ok' && token) {
        originalRequest.headers.Authorization = `Bearer ${token}`;
        return api(originalRequest);
      }
      // Only a refusal ends the session, and only once (by the caller that
      // ran the refresh). No answer, a 500 or a 429 keeps the tokens: the
      // next request renews again once FinMatrix answers, and this one fails
      // as what it is.
      if (outcome === 'refused' && led) endSession(url);
      return Promise.reject(refreshError ?? error);
    }

    return Promise.reject(error);
  },
);

// ─── Error extraction ───────────────────────────────
export const extractErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data as
      | { error?: { message?: string }; message?: string | string[] }
      | string
      | undefined;

    // No answer at all: no network, a timeout, DNS/TLS failure. Say which.
    if (!error.response) return connectivityMessage(error);

    // A Heroku error page is HTML, not JSON — don't try to read fields off it.
    if (typeof data === 'string' && data.includes('<!DOCTYPE')) {
      if (status === 502 || status === 503 || status === 504) return UNREACHABLE_MESSAGE;
      if (status === 500) return 'Internal server error. Please try again later.';
      return `Server error (${status}). Please try again later.`;
    }

    // The throttler's own text is a class name ("ThrottlerException: Too Many
    // Requests", and older servers label it INTERNAL_ERROR), so a plain 429
    // gets our sentence; a 429 with its own code (EXPORT_RATE_LIMITED) keeps
    // the server's specific one.
    const serverCode =
      typeof data === 'object' && data !== null ? (data as { error?: { code?: string } }).error?.code : undefined;
    if (status === 429 && (!serverCode || serverCode === 'RATE_LIMIT' || serverCode === 'INTERNAL_ERROR')) {
      return 'Too many attempts. Please wait a few minutes and try again.';
    }

    // Not the server's wording, which names a request header.
    if (serverCode === SAVE_IN_PROGRESS_CODE) return SAVE_IN_PROGRESS_MESSAGE;
    if (serverCode === KEY_REUSED_CODE) return KEY_REUSED_MESSAGE;

    if (typeof data === 'object' && data !== null) {
      // NestJS standard: { error: { message } }
      const serverMsg = data.error?.message;
      if (serverMsg) return serverMsg;
      // Validation pipe: { message } or { message: [...] }
      if (data.message) {
        return Array.isArray(data.message)
          ? data.message.join(', ')
          : String(data.message);
      }
    }

    if (status === 401) return 'Invalid email or password.';
    if (status === 403) return 'You do not have permission for this action.';
    if (status === 404) return 'Resource not found.';
    if (status === 502 || status === 503 || status === 504) return UNREACHABLE_MESSAGE;
    if (status === 500) return 'Internal server error. Please try again later.';
  }
  return (error as Error)?.message || 'An unexpected error occurred.';
};

/**
 * The server's `error.code`.
 *
 * This matters more here than it did on mobile: the backend's exception filter
 * copies only `code`, `message` and `details` off a thrown error and DROPS
 * every other key — `companyStatus`, `rejectionReason`, `email`, `feature` are
 * all thrown by the auth module and none of them arrive. The code is the only
 * reliable discriminator a screen has.
 */
export const extractErrorCode = (error: unknown): string | undefined => {
  if (axios.isAxiosError(error)) {
    // No answer: OFFLINE or UNREACHABLE, so pages can tell a dropped
    // connection from a refusal (networks/network/networkErrors.ts).
    if (!error.response) {
      return error.code === 'ERR_CANCELED' ? error.code : connectivityCodeFor(error);
    }
    const data = error.response?.data as
      | { error?: { code?: string }; code?: string }
      | undefined;
    const code = data?.error?.code ?? data?.code;
    if (!code && isConnectivityError(error)) return UNREACHABLE_CODE;
    return code;
  }
  return (error as { code?: string })?.code;
};

/**
 * The structured `error.details` the server attaches to some refusals — the
 * short items of a backorder, the breakdown of a credit-limit check.
 */
export const extractErrorDetails = (error: unknown): unknown => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { error?: { details?: unknown } } | undefined;
    return data?.error?.details;
  }
  return (error as { details?: unknown })?.details;
};

/** An Error that reaches a screen with its server code, status and details intact. */
export class ApiError extends Error {
  code?: string;
  status?: number;
  details?: unknown;
  /** FinMatrix ended the session (a refused refresh, a suspension); the boot check signs out on it. */
  sessionEnded?: boolean;
  constructor(message: string, code?: string, status?: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/**
 * Wrap a caught axios error, keeping both the readable message and the code.
 * Drop-in replacement for `new Error(extractErrorMessage(e))`.
 */
export const toApiError = (error: unknown): ApiError =>
  // Already one (a refusal from the refresh, an upload's error): rebuilding
  // it would drop its status, and with it the difference between "not found"
  // and "could not be loaded".
  error instanceof ApiError
    ? error
    : Object.assign(
        new ApiError(
          extractErrorMessage(error),
          extractErrorCode(error),
          axios.isAxiosError(error) ? error.response?.status : undefined,
          extractErrorDetails(error),
        ),
        (error as { sessionEnded?: boolean } | null)?.sessionEnded ? { sessionEnded: true } : {},
      );

// ─── Response unwrapping ────────────────────────────
/**
 * THE unwrapper. Use this on every response; never reach for `res.data.data`.
 *
 * Most handlers are wrapped by ResponseEnvelopeInterceptor into
 * `{ success, data }`. Nine report endpoints are not: ReportsController writes
 * `res.json(data)` directly, so profit-loss, balance-sheet, ar-aging, ap-aging,
 * inventory-valuation, trial-balance, cash-flow, delivery-report and aging come
 * back as bare payloads. `/reports/dashboard` and `/reports/analytics-dashboard`
 * ARE enveloped. The three-way fallback below covers both without the caller
 * needing to know which kind it asked for.
 *
 * Caveat worth knowing before you build pagination: the envelope keeps only
 * `data` and `message`. A service returning `{ data, summary, pagination }` or
 * `{ data, total }` is flattened, and that metadata never reaches us.
 */
export const unwrapEnvelope = <T = unknown>(response: unknown): T => {
  const r = response as
    | { success?: boolean; data?: unknown }
    | undefined;
  if (r?.success && r.data !== undefined) return r.data as T;
  const nested = r?.data as { success?: boolean; data?: unknown } | undefined;
  if (nested?.success && nested.data !== undefined) return nested.data as T;
  return (r?.data ?? r) as T;
};

// ─── Maker-checker ──────────────────────────────────
/**
 * What a staff member gets back instead of the document they submitted.
 *
 * There is no "create approval" endpoint. Each domain controller branches
 * inline: staff POST the ordinary business endpoint and receive HTTP 200/201
 * with this payload, having created exactly one approval row — no ledger entry,
 * no document, no stock movement. The raw request body is stored and replayed
 * when an owner approves.
 *
 * So a 2xx does NOT mean the invoice exists. Every gated write must ask.
 */
export interface PendingApproval {
  pending: true;
  requestId: string;
  type: string;
  summary: string;
  message: string;
}

export const isPendingApproval = (data: unknown): data is PendingApproval =>
  typeof data === 'object' &&
  data !== null &&
  (data as { pending?: unknown }).pending === true;

// ─── Binary endpoints ───────────────────────────────
/**
 * Fetch an authenticated binary route as an object URL.
 *
 * Seven routes stream bytes rather than JSON — invoice PDFs, payslip PDFs, bill
 * payment proofs, delivery bill photos, billing screenshots. None of them are
 * public, so a plain `<a href>` or `<img src>` 401s: the browser will not
 * attach the Authorization header. Fetch it here, hand back a blob URL.
 *
 * The caller owns the URL and must URL.revokeObjectURL() it when done, or the
 * blob is pinned in memory for the life of the document.
 */
export const authedBlobUrl = async (
  path: string,
  config?: AxiosRequestConfig,
): Promise<string> => URL.createObjectURL(await authedBlob(path, config));

/** The file itself, for printing, downloading or sharing it. */
export const authedBlob = async (path: string, config?: AxiosRequestConfig): Promise<Blob> => {
  const response = await api.get<Blob>(path, {
    ...config,
    responseType: 'blob',
  });
  return response.data;
};

/**
 * An Idempotency-Key header for a mutation that must not run twice.
 *
 * The server honours this (common/interceptors/idempotency.interceptor.ts):
 * a replayed key returns the first response instead of doing the work again.
 * Worth having on approve, reject, subscription assignment and the expiry
 * scan, where a double-tap on a slow connection otherwise means a second
 * round of side effects — emails sent twice, revenue recorded twice.
 */
export const idempotent = (): AxiosRequestConfig => ({
  headers: { 'Idempotency-Key': crypto.randomUUID() },
});
