/**
 * @vitest-environment jsdom
 */
import { MutationObserver, onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __unwireQueryConnectivityForTests,
  pollWhileOnline,
  queryClient,
  retryOnce,
  retryOnceUnless404,
  wireQueryConnectivity,
} from '@/app/queryClient';
import { ApiError } from '@/networks/network/apiHelpers';
import {
  __resetConnectivityForTests,
  getConnection,
  reportApiOk,
  setHealthUrl,
  startConnectivity,
} from '@/networks/network/connectivity';
import { OFFLINE_CODE, UNREACHABLE_CODE } from '@/networks/network/networkErrors';

// TanStack used to pause every query and mutation while the browser was
// offline: pages fell through to "not found" or an empty list, and an
// approval sat on its spinner until it posted by itself on reconnect. Now nothing pauses,
// TanStack's online state follows FinMatrix's own connectivity, and its switch
// back to online refetches what failed.

let online = true;
const fetchMock = vi.fn();

const goOffline = () => {
  online = false;
  window.dispatchEvent(new Event('offline'));
};
const goOnline = () => {
  online = true;
  window.dispatchEvent(new Event('online'));
};
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => {
  online = true;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  __resetConnectivityForTests();
  __unwireQueryConnectivityForTests();
  setHealthUrl('http://api.test/api/v1/health');
  startConnectivity();
  queryClient.clear();
  // What QueryClientProvider does: subscribe the client to the online state.
  queryClient.mount();
});
afterEach(() => {
  queryClient.unmount();
  queryClient.clear();
  __unwireQueryConnectivityForTests();
  __resetConnectivityForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the online state', () => {
  it('starts from the connectivity as it is when wired', () => {
    goOffline();
    wireQueryConnectivity();
    expect(onlineManager.isOnline()).toBe(false);
  });

  it('follows it both ways, "can\'t reach FinMatrix" counting as offline', async () => {
    wireQueryConnectivity();
    expect(onlineManager.isOnline()).toBe(true);

    goOffline();
    expect(onlineManager.isOnline()).toBe(false);

    // The network is back but FinMatrix does not answer yet.
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    goOnline();
    await flush();
    expect(getConnection()).toBe('unreachable');
    expect(onlineManager.isOnline()).toBe(false);

    reportApiOk();
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('is wired once, however often it is called', () => {
    wireQueryConnectivity();
    const spy = vi.spyOn(onlineManager, 'setEventListener');
    wireQueryConnectivity();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('queries', () => {
  it('fail at once offline instead of pausing, and refetch by themselves on reconnect', async () => {
    wireQueryConnectivity();
    goOffline();
    const queryFn = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('No internet connection.', OFFLINE_CODE))
      .mockResolvedValueOnce(['inv-1']);
    const observer = new QueryObserver(queryClient, { queryKey: ['companies'], queryFn });
    const states: string[] = [];
    const unsubscribe = observer.subscribe((r) => states.push(`${r.status}/${r.fetchStatus}`));

    await vi.waitFor(() => expect(observer.getCurrentResult().status).toBe('error'));
    // Never "paused": the page shows its offline state, not a blank.
    expect(states).not.toContain('pending/paused');
    expect(queryFn).toHaveBeenCalledTimes(1); // no retry while offline

    fetchMock.mockResolvedValue({ ok: true } as Response);
    goOnline();
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toEqual(['inv-1']));
    unsubscribe();
  });
});

describe('mutations', () => {
  it('run offline instead of waiting to post on reconnect', async () => {
    wireQueryConnectivity();
    goOffline();
    const mutationFn = vi.fn().mockRejectedValue(new ApiError('No internet connection.', OFFLINE_CODE));
    const observer = new MutationObserver(queryClient, { mutationFn });

    await expect(observer.mutate({})).rejects.toMatchObject({ code: OFFLINE_CODE });
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(observer.getCurrentResult().isPaused).toBe(false);
  });
});

describe('retryOnce', () => {
  it('retries once, as before', () => {
    const e = new ApiError('Server error', 'INTERNAL', 500);
    expect(retryOnce(0, e)).toBe(true);
    expect(retryOnce(1, e)).toBe(false);
    expect(retryOnce(0, new ApiError("Can't reach FinMatrix", UNREACHABLE_CODE))).toBe(true);
  });

  it('never while offline', () => {
    expect(retryOnce(0, new ApiError('No internet connection.', OFFLINE_CODE))).toBe(false);
    goOffline();
    expect(retryOnce(0, new ApiError('Server error', 'INTERNAL', 500))).toBe(false);
  });

  it('skips a 404 when asked', () => {
    const gone = new ApiError('Not found', 'NOT_FOUND', 404);
    expect(retryOnce(0, gone)).toBe(true);
    expect(retryOnceUnless404(0, gone)).toBe(false);
  });
});

describe('pollWhileOnline', () => {
  it('polls online and stops offline', () => {
    wireQueryConnectivity();
    const interval = pollWhileOnline(30_000);
    expect(interval()).toBe(30_000);
    goOffline();
    expect(interval()).toBe(false);
  });
});
