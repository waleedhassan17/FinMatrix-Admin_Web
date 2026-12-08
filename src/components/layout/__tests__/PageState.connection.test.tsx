/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import type { ColumnDef } from '@tanstack/react-table';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A failed load used to read as "not found" on a page and "No companies have registered yet."
// on a list. The shared states now tell the connection's failures apart from
// a real 404 or an empty list.

const conn = vi.hoisted(() => ({ value: 'online' as string }));
vi.mock('@/hooks/useConnection', () => ({
  useConnection: () => conn.value,
  useOnReconnect: () => undefined,
}));
vi.mock('@/networks/network/connectivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/networks/network/connectivity')>()),
  retryNow: vi.fn(async () => true),
}));

import { ErrorBanner, PageMessage } from '@/components/layout/PageState';
import { DataTable } from '@/components/ui/DataTable';
import { ApiError } from '@/networks/network/apiHelpers';
import { OFFLINE_CODE, OFFLINE_MESSAGE, UNREACHABLE_CODE, UNREACHABLE_MESSAGE } from '@/networks/network/networkErrors';

beforeEach(() => {
  conn.value = 'online';
  vi.clearAllMocks();
});

const page = (error: unknown, onRetry = vi.fn()) =>
  render(
    <MemoryRouter>
      <PageMessage tone="error" title="Could not load this company" error={error} onRetry={onRetry} backTo="/companies" />
    </MemoryRouter>,
  );

describe('PageMessage', () => {
  it('offline: "You\'re offline", and that the page loads by itself', () => {
    conn.value = 'offline';
    page(new ApiError(OFFLINE_MESSAGE, OFFLINE_CODE));
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(screen.getByText(/loads by itself when you're back online/)).toBeTruthy();
  });

  it("FinMatrix not answering: \"Can't reach FinMatrix\"", () => {
    conn.value = 'unreachable';
    page(new ApiError(UNREACHABLE_MESSAGE, UNREACHABLE_CODE, 503));
    expect(screen.getByText("Can't reach FinMatrix")).toBeTruthy();
  });

  it('one request unanswered while FinMatrix answers: no promise to load by itself', () => {
    page(new ApiError(UNREACHABLE_MESSAGE, UNREACHABLE_CODE));
    expect(screen.queryByText(/loads by itself/)).toBeNull();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy();
  });

  it("any other failure keeps the page's own words", () => {
    page(new ApiError('Boom', 'INTERNAL', 500));
    expect(screen.getByText('Could not load this company')).toBeTruthy();
  });

  it('Try again retries', async () => {
    const onRetry = vi.fn();
    page(new ApiError('Boom', 'INTERNAL', 500), onRetry);
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('ErrorBanner', () => {
  it('a section offline says it loads by itself, not in red', () => {
    conn.value = 'offline';
    render(<ErrorBanner error={new ApiError(OFFLINE_MESSAGE, OFFLINE_CODE)} fallback="Could not load companies." />);
    expect(screen.getByRole('status').textContent).toMatch(/You're offline. This loads by itself/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("FinMatrix not answering: \"Can't reach FinMatrix\"", () => {
    conn.value = 'unreachable';
    render(<ErrorBanner error={new ApiError(UNREACHABLE_MESSAGE, UNREACHABLE_CODE, 503)} fallback="Could not load companies." />);
    expect(screen.getByRole('status').textContent).toMatch(/Can't reach FinMatrix/);
  });

  it('one request unanswered while FinMatrix answers: the reason as an alert, no promise', () => {
    render(<ErrorBanner error={new ApiError(UNREACHABLE_MESSAGE, UNREACHABLE_CODE)} fallback="Could not load companies." />);
    expect(screen.getByRole('alert').textContent).toContain(UNREACHABLE_MESSAGE);
    expect(screen.queryByText(/loads by itself/)).toBeNull();
  });

  it('otherwise the reason, as an alert', () => {
    render(<ErrorBanner error={new ApiError('Boom', 'INTERNAL', 500)} fallback="Could not load companies." />);
    expect(screen.getByRole('alert').textContent).toContain('Boom');
  });
});

describe('DataTable', () => {
  const columns: ColumnDef<{ id: string }, unknown>[] = [{ accessorKey: 'id', header: 'ID' }];

  it('with no rows and an error, the error — not the empty message', () => {
    conn.value = 'offline';
    render(
      <DataTable
        columns={columns}
        data={[]}
        empty={<p>No companies have registered yet.</p>}
        error={new ApiError(OFFLINE_MESSAGE, OFFLINE_CODE)}
        onRetry={() => undefined}
      />,
    );
    expect(screen.queryByText('No companies have registered yet.')).toBeNull();
    expect(screen.getByText(/You're offline/)).toBeTruthy();
  });

  it('rows already shown stay when a refetch fails', () => {
    render(
      <DataTable columns={columns} data={[{ id: 'Al-Noor Traders' }]} empty={<p>No companies have registered yet.</p>} error={new ApiError('Boom', 'X', 500)} />,
    );
    expect(screen.getByText('Al-Noor Traders')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('with no error, the empty message as before', () => {
    render(<DataTable columns={columns} data={[]} empty={<p>No companies have registered yet.</p>} />);
    expect(screen.getByText('No companies have registered yet.')).toBeTruthy();
  });
});
