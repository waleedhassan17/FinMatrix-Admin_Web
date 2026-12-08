/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetConnectivityForTests,
  getConnection,
  isDeviceOffline,
  onReconnect,
  PROBE_DELAYS_MS,
  reportApiOk,
  reportApiUnreachable,
  retryNow,
  setHealthUrl,
  startConnectivity,
} from '@/networks/network/connectivity';

let online = true;
const fetchMock = vi.fn();

const answer = (ok: boolean) => fetchMock.mockResolvedValueOnce({ ok } as Response);
const fail = () => fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const goOffline = () => {
  online = false;
  window.dispatchEvent(new Event('offline'));
};
const goOnline = () => {
  online = true;
  window.dispatchEvent(new Event('online'));
};

beforeEach(() => {
  vi.useFakeTimers();
  online = true;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  __resetConnectivityForTests();
  setHealthUrl('http://api.test/api/v1/health');
  startConnectivity();
});
afterEach(() => {
  __resetConnectivityForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('connectivity', () => {
  it('starts online and refuses nothing', () => {
    expect(getConnection()).toBe('online');
    expect(isDeviceOffline()).toBe(false);
  });

  it('goes offline on the browser event, at once', () => {
    goOffline();
    expect(getConnection()).toBe('offline');
    expect(isDeviceOffline()).toBe(true);
    // Nothing to probe with no network.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says online again only once FinMatrix answers, and fires the reconnect once', async () => {
    const reconnected = vi.fn();
    onReconnect(reconnected);
    goOffline();

    fail();
    goOnline();
    // The network is back but nothing has answered: still "offline".
    expect(getConnection()).toBe('offline');
    await flush();
    expect(getConnection()).toBe('unreachable');
    expect(reconnected).not.toHaveBeenCalled();

    answer(true);
    await vi.advanceTimersByTimeAsync(PROBE_DELAYS_MS[0]);
    expect(getConnection()).toBe('online');
    expect(reconnected).toHaveBeenCalledTimes(1);
  });

  it('confirms an unanswered request with a probe before saying anything', async () => {
    answer(true);
    reportApiUnreachable();
    await flush();
    // One slow request is not an outage.
    expect(getConnection()).toBe('online');

    answer(false);
    reportApiUnreachable();
    await flush();
    expect(getConnection()).toBe('unreachable');
  });

  it('backs off between probes while FinMatrix stays away', async () => {
    fail();
    reportApiUnreachable();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fail();
    await vi.advanceTimersByTimeAsync(PROBE_DELAYS_MS[0]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fail();
    await vi.advanceTimersByTimeAsync(PROBE_DELAYS_MS[1] - 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('comes back as soon as any request is answered', async () => {
    fail();
    reportApiUnreachable();
    await flush();
    expect(getConnection()).toBe('unreachable');
    reportApiOk();
    expect(getConnection()).toBe('online');
  });

  it('stops probing while the tab is hidden and asks again when it returns', async () => {
    fail();
    reportApiUnreachable();
    await flush();
    const before = fetchMock.mock.calls.length;

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(PROBE_DELAYS_MS.at(-1)! * 3);
    expect(fetchMock.mock.calls.length).toBe(before);

    answer(true);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(getConnection()).toBe('online');
  });

  it('Try again asks FinMatrix now', async () => {
    fail();
    reportApiUnreachable();
    await flush();
    answer(true);
    await expect(retryNow()).resolves.toBe(true);
    expect(getConnection()).toBe('online');
  });
});
