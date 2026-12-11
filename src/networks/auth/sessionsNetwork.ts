import { api, toApiError, unwrapEnvelope } from '@/networks/network/apiHelpers';
import { toSignedInDevices, type SignedInDevice } from '@/models/session';

/**
 * The account's signed-in devices (backend auth.controller: /auth/sessions).
 * The user and "this browser" come from the access token.
 *
 * Failures are ApiErrors with the status and code kept: a 404 from GET means
 * the server predates the list, and SESSION_NOT_FOUND on DELETE means the
 * device was signed out already.
 */

/** The server's code for a session that is not signed in any more. */
export const SESSION_GONE = 'SESSION_NOT_FOUND';

export const getSessions = async (): Promise<SignedInDevice[]> => {
  try {
    const res = await api.get('/auth/sessions');
    return toSignedInDevices(unwrapEnvelope<unknown>(res.data));
  } catch (e) {
    throw toApiError(e);
  }
};

/** Sign one device out. One signed out already counts as done. */
export const signOutSession = async (id: string): Promise<void> => {
  try {
    await api.delete(`/auth/sessions/${encodeURIComponent(id)}`);
  } catch (e) {
    const err = toApiError(e);
    if (err.code === SESSION_GONE) return;
    throw err;
  }
};

/** Sign out of every other device; this browser stays signed in. How many ended. */
export const signOutOtherSessions = async (): Promise<number> => {
  try {
    const res = await api.post('/auth/sessions/sign-out-others');
    const body = unwrapEnvelope<{ revoked?: unknown } | null>(res.data);
    const n = body?.revoked;
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
  } catch (e) {
    throw toApiError(e);
  }
};
