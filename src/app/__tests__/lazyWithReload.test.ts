/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChunkConnectionError, loadWithReload } from '@/app/lazyWithReload';
import { __resetConnectivityForTests } from '@/networks/network/connectivity';
import { isConnectivityError, OFFLINE_CODE, UNREACHABLE_CODE } from '@/networks/network/networkErrors';

// Opening a page whose code was not loaded yet, offline, used to spend the
// app's one reload — which swapped the tab for the browser's own offline page
// and lost FinMatrix. A reload is for a stale deploy; offline is not one.

const MARKER = '@finmatrix/chunkReloadAttempted';
const chunkError = () => new TypeError('Failed to fetch dynamically imported module: /assets/CompaniesPage-x.js');

let online = true;
const fetchMock = vi.fn();
const reload = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  online = true;
  fetchMock.mockReset();
  reload.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, origin: 'http://app.test', reload });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  window.sessionStorage.clear();
  __resetConnectivityForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Run the loader with its retry pause elapsed. */
const run = async (loader: () => Promise<unknown>) => {
  const result = loadWithReload(loader);
  const settled = result.then(
    (v) => ({ ok: true as const, v }),
    (e: unknown) => ({ ok: false as const, e }),
  );
  await vi.advanceTimersByTimeAsync(600);
  return Promise.race([settled, Promise.resolve({ pending: true as const })]);
};

describe('loadWithReload', () => {
  it('retries once and loads', async () => {
    const loader = vi.fn().mockRejectedValueOnce(chunkError()).mockResolvedValueOnce({ default: 'Page' });
    await expect(run(loader)).resolves.toEqual({ ok: true, v: { default: 'Page' } });
    expect(reload).not.toHaveBeenCalled();
  });

  it('offline, keeps the app: no reload, the reload kept for later, an OFFLINE error', async () => {
    online = false;
    const loader = vi.fn().mockRejectedValue(chunkError());
    const outcome = await run(loader);
    expect(outcome).toMatchObject({ ok: false });
    const e = (outcome as { e: unknown }).e;
    expect(e).toBeInstanceOf(ChunkConnectionError);
    expect(e).toMatchObject({ code: OFFLINE_CODE });
    expect(isConnectivityError(e)).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(MARKER)).toBeNull();
  });

  it('with the site not answering, keeps the app too: UNREACHABLE', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const loader = vi.fn().mockRejectedValue(chunkError());
    const outcome = await run(loader);
    expect((outcome as { e: unknown }).e).toMatchObject({ code: UNREACHABLE_CODE });
    expect(fetchMock.mock.calls[0][0]).toBe('http://app.test/');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'HEAD', cache: 'no-store' });
    expect(reload).not.toHaveBeenCalled();
  });

  it('with the site answering, reloads once for a fresh build (a stale deploy)', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 } as Response);
    const loader = vi.fn().mockRejectedValue(chunkError());
    const outcome = await run(loader);
    expect(outcome).toEqual({ pending: true });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(MARKER)).not.toBeNull();
  });

  it('never reloads twice in a tab', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 } as Response);
    window.sessionStorage.setItem(MARKER, '1');
    const original = chunkError();
    const loader = vi.fn().mockRejectedValue(original);
    const outcome = await run(loader);
    expect(outcome).toEqual({ ok: false, e: original });
    expect(reload).not.toHaveBeenCalled();
  });
});
