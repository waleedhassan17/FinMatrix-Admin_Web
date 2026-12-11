import { ApiError } from '@/networks/network/apiHelpers';

/**
 * Whether a failed boot check (/auth/me) is FinMatrix ending the session —
 * the one case that signs out.
 *
 * The API client marks `sessionEnded` when FinMatrix refused the token
 * refresh, or answered ACCOUNT_SUSPENDED / SESSION_REVOKED (signed out of all
 * devices). Besides that, only a final 4xx in FinMatrix's own words (a
 * removed user's 404) ends it. Not 408 or 429, nothing without an answer, no
 * 5xx, and no 4xx page from something other than FinMatrix: a Wi-Fi sign-in
 * page or a proxy's 403 used to sign people out.
 */
export function isSessionRefusal(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.sessionEnded) return true;
  if (error.status === undefined || !error.code) return false;
  return error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
}
