import { ApiError } from '@/networks/network/apiHelpers';

/**
 * Whether a failed boot check (/auth/me) is FinMatrix refusing the session —
 * the one case that signs out. A 4xx is final (401 after the refresh was
 * refused, 403 for a suspended account, 404 for a removed user); 408 and 429
 * are not, and neither is anything without an answer or a 5xx.
 */
export function isSessionRefusal(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status === undefined) return false;
  return error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
}
