import axios, { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The session ends only when FinMatrix refuses it. A refresh that got no
// answer (offline, a timeout, the API down), a 500 or a 429 used to clear the
// tokens and show "Your session expired" — signing people out of the web
// console every time the API restarted for a deploy.

const store = vi.hoisted(() => ({ access: 'old' as string | null, refresh: 'refresh-1' as string | null }));

vi.mock('@/utils/storage', () => ({
  clearTokens: vi.fn(() => {
    store.access = null;
    store.refresh = null;
  }),
  getAccessToken: vi.fn(() => store.access),
  getRefreshToken: vi.fn(() => store.refresh),
  setTokens: vi.fn((a: string, r: string) => {
    store.access = a;
    store.refresh = r;
  }),
}));
vi.mock('@/utils/authEvents', () => ({
  emitSessionExpired: vi.fn(),
  isIntentionalSignOut: vi.fn(() => false),
}));

import { api, REFRESH_TIMEOUT_MS, toApiError } from '@/networks/network/apiHelpers';
import { OFFLINE_CODE, SESSION_EXPIRED_CODE, UNREACHABLE_CODE } from '@/networks/network/networkErrors';
import { emitSessionExpired } from '@/utils/authEvents';
import { clearTokens } from '@/utils/storage';

type Reply = { status: number; data?: unknown } | 'network';

/** Answers `api` requests in order; a 401 for the old token, 200 otherwise. */
const adapterCalls: InternalAxiosRequestConfig[] = [];
const replies: Reply[] = [];
const adapter = async (config: InternalAxiosRequestConfig) => {
  adapterCalls.push(config);
  const reply = replies.shift() ?? { status: 200, data: { ok: true } };
  if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
  const response = { status: reply.status, statusText: '', headers: {}, config, data: reply.data ?? {} };
  if (reply.status >= 400) {
    throw new AxiosError(`Request failed with status code ${reply.status}`, undefined, config, undefined, response);
  }
  return response;
};

const refreshFailure = (status?: number) =>
  new AxiosError(
    status ? `Request failed with status code ${status}` : 'Network Error',
    status ? undefined : 'ERR_NETWORK',
    undefined,
    undefined,
    status
      ? {
          status,
          statusText: '',
          headers: {},
          config: { headers: new AxiosHeaders() },
          // FinMatrix refuses in its own envelope; other statuses carry none.
          data: [400, 401, 403].includes(status)
            ? { success: false, error: { code: 'INVALID_TOKEN', message: 'Refresh token has been revoked or expired' } }
            : {},
        }
      : undefined,
  );

const pair = (access: string, refresh: string) => ({ data: { success: true, data: { accessToken: access, refreshToken: refresh } } });

beforeEach(() => {
  vi.clearAllMocks();
  store.access = 'old';
  store.refresh = 'refresh-1';
  adapterCalls.length = 0;
  replies.length = 0;
  api.defaults.adapter = adapter;
  // The refresh is a bare axios.post: never let a test send it for real.
  vi.spyOn(axios, 'post').mockRejectedValue(new Error('Unplanned refresh in a test'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a 401 renews the session', () => {
  it('retries the request with the new token', async () => {
    replies.push({ status: 401 });
    const refresh = vi.spyOn(axios, 'post').mockResolvedValueOnce(pair('new', 'refresh-2'));

    await expect(api.get('/super-admin/companies')).resolves.toMatchObject({ status: 200 });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0][2]).toMatchObject({ timeout: REFRESH_TIMEOUT_MS });
    expect(adapterCalls[1].headers.Authorization).toBe('Bearer new');
    expect(emitSessionExpired).not.toHaveBeenCalled();
  });

  it('refreshes once for requests that fail together', async () => {
    replies.push({ status: 401 }, { status: 401 }, { status: 401 });
    const refresh = vi.spyOn(axios, 'post').mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(pair('new', 'refresh-2')), 5)),
    );

    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('only a refusal ends the session', () => {
  it('signs out when FinMatrix refuses the refresh', async () => {
    replies.push({ status: 401 });
    vi.spyOn(axios, 'post').mockRejectedValueOnce(refreshFailure(401));

    await expect(api.get('/super-admin/companies')).rejects.toBeTruthy();
    expect(clearTokens).toHaveBeenCalledTimes(1);
    expect(emitSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('signs out when no refresh token is stored, with a coded error', async () => {
    store.refresh = null;
    replies.push({ status: 401 });
    const refresh = vi.spyOn(axios, 'post');

    const err = await api.get('/super-admin/companies').catch((e: unknown) => e);
    expect(refresh).not.toHaveBeenCalled();
    expect(toApiError(err)).toMatchObject({ code: SESSION_EXPIRED_CODE, status: 401 });
    expect(emitSessionExpired).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no answer', undefined],
    ['a 500', 500],
    ['a 429', 429],
    ['a 503', 503],
  ])('keeps the session when the refresh got %s', async (_label, status) => {
    replies.push({ status: 401 });
    vi.spyOn(axios, 'post').mockRejectedValueOnce(refreshFailure(status));

    const err = await api.get('/super-admin/companies').catch((e: unknown) => e);
    expect(err).toBeTruthy();
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
    expect(store.refresh).toBe('refresh-1');
  });

  it('fails an unanswered refresh as a connectivity error', async () => {
    replies.push({ status: 401 });
    vi.spyOn(axios, 'post').mockRejectedValueOnce(refreshFailure());

    const err = await api.get('/super-admin/companies').catch((e: unknown) => e);
    expect(toApiError(err).code).toBe(UNREACHABLE_CODE);
  });

  it('rejects every queued request too, and signs out only once', async () => {
    replies.push({ status: 401 }, { status: 401 });
    vi.spyOn(axios, 'post').mockImplementation(
      () => new Promise((_resolve, reject) => setTimeout(() => reject(refreshFailure(401)), 5)),
    );

    const results = await Promise.allSettled([api.get('/a'), api.get('/b')]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(emitSessionExpired).toHaveBeenCalledTimes(1);
  });
});

describe('tabs share the session', () => {
  it("uses another tab's new pair instead of refreshing again", async () => {
    // The other tab renewed while this request was out; it comes back 401.
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      if (adapterCalls.length === 0) {
        store.access = 'other-tab';
        store.refresh = 'refresh-2';
      }
      return adapter(config);
    };
    replies.push({ status: 401 });
    const refresh = vi.spyOn(axios, 'post');

    await expect(api.get('/super-admin/companies')).resolves.toMatchObject({ status: 200 });
    expect(refresh).not.toHaveBeenCalled();
    expect(adapterCalls[1].headers.Authorization).toBe('Bearer other-tab');
  });

  it('adopts instead of signing out when the refusal came from a token another tab rotated', async () => {
    replies.push({ status: 401 });
    vi.spyOn(axios, 'post').mockImplementationOnce(async () => {
      // The other tab won the race and saved its pair before this refusal.
      store.access = 'other-tab';
      store.refresh = 'refresh-2';
      throw refreshFailure(401);
    });

    await expect(api.get('/super-admin/companies')).resolves.toMatchObject({ status: 200 });
    expect(clearTokens).not.toHaveBeenCalled();
    expect(emitSessionExpired).not.toHaveBeenCalled();
    expect(adapterCalls[1].headers.Authorization).toBe('Bearer other-tab');
  });

  it('takes the cross-tab lock when the browser has Web Locks', async () => {
    const request = vi.fn((_name: string, _opts: unknown, fn: () => Promise<unknown>) => fn());
    vi.stubGlobal('navigator', { onLine: true, locks: { request } });
    replies.push({ status: 401 });
    vi.spyOn(axios, 'post').mockResolvedValueOnce(pair('new', 'refresh-2'));

    await api.get('/super-admin/companies');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe('finmatrix-token-refresh');
  });
});

describe('offline', () => {
  it('refuses at once without sending, as an OFFLINE connectivity error', async () => {
    vi.stubGlobal('navigator', { onLine: false });

    const err = await api.get('/super-admin/companies').catch((e: unknown) => e);
    expect(adapterCalls).toHaveLength(0);
    expect(toApiError(err)).toMatchObject({
      code: OFFLINE_CODE,
      message: 'No internet connection. Check your connection and try again.',
    });
  });
});
