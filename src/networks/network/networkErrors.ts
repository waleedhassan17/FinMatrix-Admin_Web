// ═══════════════════════════════════════════════════════
// FinMatrix Admin — connectivity errors (what a dropped connection looks like)
// ═══════════════════════════════════════════════════════
// Kept out of apiHelpers.ts on purpose: several tests mock that module with
// partial factories, and a helper added there would arrive as undefined in
// every page those tests render. Mirrors the app's networkErrors.ts.
//
// A connectivity failure is one where FinMatrix never answered: no response at
// all (no network, DNS, TLS, a timeout), or the proxy's 502/503/504 while the
// API is down. It is never a reason to sign anyone out, and its message says
// what the user can do about it.

import { looksOffline } from './connectivity';

export const OFFLINE_CODE = 'OFFLINE';
export const UNREACHABLE_CODE = 'UNREACHABLE';
export type ConnectivityCode = typeof OFFLINE_CODE | typeof UNREACHABLE_CODE;

export const OFFLINE_MESSAGE = 'No internet connection. Check your connection and try again.';
export const UNREACHABLE_MESSAGE = "Can't reach FinMatrix right now. Please try again in a moment.";
export const TIMEOUT_MESSAGE = 'FinMatrix took too long to answer. Check your connection and try again.';

/**
 * A retried save reached FinMatrix while its first try was still being
 * recorded (409 IDEMPOTENCY_IN_PROGRESS). Saving again a moment later replays
 * the first try's result, so that is the advice.
 */
export const SAVE_IN_PROGRESS_CODE = 'IDEMPOTENCY_IN_PROGRESS';
export const SAVE_IN_PROGRESS_MESSAGE = 'Your first try is still being saved. Wait a moment, then save again.';
/**
 * One save key sent with a different request (422 IDEMPOTENCY_KEY_REUSED): the
 * form changed what it was saving between tries. Reloading the page starts a
 * fresh save.
 */
export const KEY_REUSED_CODE = 'IDEMPOTENCY_KEY_REUSED';
export const KEY_REUSED_MESSAGE =
  'This save was already sent with different details. Reload the page, check the list, then save again if it is missing.';

/** The code a request is refused with when there is no session left to use. */
export const SESSION_EXPIRED_CODE = 'SESSION_EXPIRED';

interface ErrorLike {
  code?: unknown;
  status?: unknown;
  message?: unknown;
  isAxiosError?: unknown;
  response?: { status?: number; data?: unknown } | undefined;
}

const asErrorLike = (e: unknown): ErrorLike | null =>
  e !== null && typeof e === 'object' ? (e as ErrorLike) : null;

const serverCodeOf = (e: ErrorLike): unknown => {
  const data = e.response?.data as { error?: { code?: unknown } } | undefined;
  return data?.error?.code;
};

/**
 * True for "your first try is still being saved", in any shape a failed save
 * reaches a page in: an ApiError's code, the raw axios 409, or the message.
 */
export const isSaveInProgress = (error: unknown): boolean => {
  const e = asErrorLike(error);
  return (
    !!e &&
    (e.code === SAVE_IN_PROGRESS_CODE ||
      serverCodeOf(e) === SAVE_IN_PROGRESS_CODE ||
      e.message === SAVE_IN_PROGRESS_MESSAGE)
  );
};

/** Proxy answers that mean "the API is not there", not "the API refused". */
const GATEWAY_STATUSES = [502, 503, 504];

const statusOf = (e: ErrorLike): number | undefined => {
  const s = e.response?.status ?? e.status;
  return typeof s === 'number' ? s : undefined;
};

/** True when FinMatrix never answered — see the header. */
export const isConnectivityError = (error: unknown): boolean => {
  const e = asErrorLike(error);
  if (!e) return false;
  if (e.code === OFFLINE_CODE || e.code === UNREACHABLE_CODE) return true;
  const status = statusOf(e);
  if (status !== undefined) return GATEWAY_STATUSES.includes(status);
  // An axios error with no response: the request never got an answer. A
  // cancelled request (a search the user typed past) is not one.
  return e.isAxiosError === true && !e.response && e.code !== 'ERR_CANCELED';
};

/** True when FinMatrix answered that the thing asked for does not exist. */
export const isNotFound = (error: unknown): boolean => {
  const e = asErrorLike(error);
  return !!e && statusOf(e) === 404;
};

/** OFFLINE when the browser's own connection is the likely cause, else UNREACHABLE. */
export const connectivityCode = (): ConnectivityCode =>
  looksOffline() ? OFFLINE_CODE : UNREACHABLE_CODE;

/**
 * The code for a connectivity failure: a proxy 502/503/504 is always
 * UNREACHABLE (the browser reached the proxy); no answer depends on the browser.
 */
export const connectivityCodeFor = (error: unknown): ConnectivityCode => {
  const e = asErrorLike(error);
  if (e?.code === OFFLINE_CODE || e?.code === UNREACHABLE_CODE) return e.code;
  return e?.response ? UNREACHABLE_CODE : connectivityCode();
};

/** The sentence for a request that got no answer. */
export const connectivityMessage = (error?: unknown): string => {
  const e = asErrorLike(error);
  if (e?.code === OFFLINE_CODE || looksOffline()) return OFFLINE_MESSAGE;
  if (e?.code === 'ECONNABORTED' || e?.code === 'ETIMEDOUT') return TIMEOUT_MESSAGE;
  return UNREACHABLE_MESSAGE;
};

/** True for the sentences above, for code that only kept the message. */
export const isConnectivityMessage = (message: unknown): boolean =>
  message === OFFLINE_MESSAGE || message === UNREACHABLE_MESSAGE || message === TIMEOUT_MESSAGE;

/**
 * The error a request is refused with when the browser has no network at all.
 * Shaped like an axios error with no response, so every existing check
 * (`!e.response`, axios.isAxiosError, extractErrorMessage) treats it as the
 * dropped connection it is.
 */
export const offlineRequestError = (config: unknown): Error =>
  Object.assign(new Error(OFFLINE_MESSAGE), {
    name: 'AxiosError',
    isAxiosError: true,
    code: 'ERR_OFFLINE',
    config,
    response: undefined,
    toJSON: () => ({ message: OFFLINE_MESSAGE, code: 'ERR_OFFLINE' }),
  });

/**
 * A dynamic import that failed: a page's code, or the PDF library, could not
 * be fetched. Offline, that is the connection, not a bug.
 */
export const isChunkLoadError = (error: unknown): boolean => {
  const message = (asErrorLike(error)?.message ?? '') as string;
  return (
    typeof message === 'string' &&
    /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i.test(
      message,
    )
  );
};

/** For code that had to be downloaded first (the PDF library) and could not be. */
export const DOWNLOAD_FAILED_MESSAGE =
  'This needs a part of FinMatrix that could not be downloaded. Check your connection and try again.';

/**
 * The sentence to show for a failed action: the connection's own words when
 * the connection is why — including the PDF library failing to download,
 * which would otherwise read "Failed to fetch dynamically imported module:
 * https://…/assets/renderer-3f2a.js" — and the error's message otherwise.
 */
export const failureMessage = (error: unknown, fallback = 'Please try again.'): string => {
  if (isConnectivityError(error)) return connectivityMessage(error);
  if (isChunkLoadError(error)) return looksOffline() ? OFFLINE_MESSAGE : DOWNLOAD_FAILED_MESSAGE;
  const message = asErrorLike(error)?.message;
  return typeof message === 'string' && message ? message : fallback;
};
