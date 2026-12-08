/**
 * @vitest-environment jsdom
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const conn = vi.hoisted(() => ({ value: 'online' as string, listeners: new Set<() => void>() }));

vi.mock('@/hooks/useConnection', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useConnection: () =>
      useSyncExternalStore(
        (l: () => void) => {
          conn.listeners.add(l);
          return () => conn.listeners.delete(l);
        },
        () => conn.value,
      ),
  };
});
vi.mock('@/networks/network/connectivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/networks/network/connectivity')>()),
  retryNow: vi.fn(async () => true),
}));

import { ConnectionStrip } from '@/features/shell/ConnectionStrip';
import { RESTORED_MS, SHOW_DELAY_MS } from '@/features/shell/connectionStripState';
import { retryNow } from '@/networks/network/connectivity';

const setConnection = (value: string) =>
  act(() => {
    conn.value = value;
    conn.listeners.forEach((l) => l());
  });
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const stripOn = () => document.documentElement.hasAttribute('data-connection-strip');

beforeEach(() => {
  vi.useFakeTimers();
  conn.value = 'online';
  conn.listeners.clear();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute('data-connection-strip');
});

describe('ConnectionStrip', () => {
  it('shows nothing while online', () => {
    render(<ConnectionStrip />);
    expect(screen.getByRole('status').textContent).toBe('');
    expect(stripOn()).toBe(false);
  });

  it('waits out a blip, then says the browser is offline and makes room', async () => {
    render(<ConnectionStrip />);
    setConnection('offline');
    await advance(SHOW_DELAY_MS - 1);
    expect(screen.queryByText('No internet connection')).toBeNull();
    await advance(1);
    expect(screen.getByText('No internet connection')).toBeTruthy();
    expect(stripOn()).toBe(true);
  });

  it('a blip shorter than the delay shows nothing', async () => {
    render(<ConnectionStrip />);
    setConnection('offline');
    await advance(SHOW_DELAY_MS / 2);
    setConnection('online');
    await advance(SHOW_DELAY_MS * 2);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it("says when FinMatrix can't be reached, and Try again asks now", async () => {
    render(<ConnectionStrip />);
    setConnection('unreachable');
    await advance(SHOW_DELAY_MS);
    expect(screen.getByText("Can't reach FinMatrix right now")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(retryNow).toHaveBeenCalledTimes(1);
    await advance(0);
  });

  it('says "Back online" for two seconds, then goes and gives the room back', async () => {
    render(<ConnectionStrip />);
    setConnection('offline');
    await advance(SHOW_DELAY_MS);
    setConnection('online');
    await advance(0);
    expect(screen.getByText('Back online')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
    await advance(RESTORED_MS);
    expect(screen.queryByText('Back online')).toBeNull();
    expect(stripOn()).toBe(false);
  });
});
