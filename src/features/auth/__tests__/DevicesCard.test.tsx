// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/networks/auth/sessionsNetwork', () => ({
  getSessions: vi.fn(),
  signOutSession: vi.fn(),
  signOutOtherSessions: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';
import { DevicesCard } from '@/features/auth/DevicesCard';
import type { SignedInDevice } from '@/models/session';
import { getSessions, signOutOtherSessions, signOutSession } from '@/networks/auth/sessionsNetwork';
import { ApiError } from '@/networks/network/apiHelpers';

const recent = new Date(Date.now() - 5 * 60_000).toISOString();
const device = (id: string, over: Partial<SignedInDevice> = {}): SignedInDevice => ({
  id,
  current: false,
  client: 'web',
  platform: 'web',
  deviceName: `Browser ${id}`,
  appVersion: null,
  signedInAt: recent,
  lastActiveAt: recent,
  ...over,
});
const here = device('here', { current: true, client: 'admin-web', deviceName: 'Chrome on Windows' });

const renderCard = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DevicesCard />
    </QueryClientProvider>,
  );

const confirmIn = (label: string) =>
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: label }));

describe('Signed-in devices in the console', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists this browser and the others', async () => {
    vi.mocked(getSessions).mockResolvedValue([here, device('a'), device('b')]);
    renderCard();
    expect(await screen.findByText('Chrome on Windows')).toBeTruthy();
    expect(screen.getByText('This browser')).toBeTruthy();
    expect(screen.getByText('FinMatrix Admin on the web · Active now')).toBeTruthy();
    // No sign-out button on this browser's own row: Sign out below does that.
    expect(screen.queryByRole('button', { name: 'Sign out of Chrome on Windows' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out of Browser a' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out others' })).toBeTruthy();
  });

  it('signs one device out after a confirm', async () => {
    vi.mocked(getSessions).mockResolvedValueOnce([here, device('a')]).mockResolvedValue([here]);
    vi.mocked(signOutSession).mockResolvedValue(undefined);
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out of Browser a' }));
    confirmIn('Sign out');
    await waitFor(() => expect(signOutSession).toHaveBeenCalledWith('a'));
    await waitFor(() => expect(screen.queryByText('Browser a')).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Signed out of Browser a');
  });

  it('puts the row back when the sign-out fails', async () => {
    vi.mocked(getSessions).mockResolvedValue([here, device('a')]);
    vi.mocked(signOutSession).mockRejectedValue(new ApiError('Request failed'));
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out of Browser a' }));
    confirmIn('Sign out');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByText('Browser a')).toBeTruthy();
  });

  it('signs out of all other devices and keeps this one', async () => {
    vi.mocked(getSessions).mockResolvedValueOnce([here, device('a'), device('b')]).mockResolvedValue([here]);
    vi.mocked(signOutOtherSessions).mockResolvedValue(2);
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out others' }));
    confirmIn('Sign out others');
    await waitFor(() => expect(signOutOtherSessions).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Browser a')).toBeNull());
    expect(screen.getByText('Chrome on Windows')).toBeTruthy();
  });

  it('stays out of the way while the server predates the list', async () => {
    vi.mocked(getSessions).mockRejectedValue(new ApiError('Not found', 'NOT_FOUND', 404));
    const { container } = renderCard();
    await waitFor(() => expect(getSessions).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
