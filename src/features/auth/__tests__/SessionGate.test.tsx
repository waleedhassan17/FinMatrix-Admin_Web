/**
 * @vitest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Opening the console used to sign the administrator out whenever the session check failed:
// offline, a slow network, a 5xx or 429 while the API restarted for a deploy.
// Now only FinMatrix refusing the session signs out; anything else keeps the
// tokens, shows a connection screen, and opens by itself when it can.

const store = vi.hoisted(() => ({ access: 'access-1' as string | null }));
const reconnect = vi.hoisted(() => ({ fn: null as null | (() => void), connection: 'online' as string }));

vi.mock('@/utils/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/storage')>()),
  hasSession: vi.fn(() => store.access !== null),
  getAccessToken: vi.fn(() => store.access),
  clearTokens: vi.fn(() => {
    store.access = null;
  }),
}));
vi.mock('@/networks/auth/authNetwork', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/networks/auth/authNetwork')>()),
  authMe: vi.fn(),
  authSignOut: vi.fn(async () => undefined),
}));
vi.mock('@/hooks/useConnection', () => ({
  useConnection: () => reconnect.connection,
  useOnReconnect: (fn: () => void) => {
    reconnect.fn = fn;
  },
}));
vi.mock('@/networks/network/connectivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/networks/network/connectivity')>()),
  retryNow: vi.fn(async () => true),
}));

import { SessionGate } from '@/features/auth/SessionGate';
import { authMe, authSignOut } from '@/networks/auth/authNetwork';
import { ApiError } from '@/networks/network/apiHelpers';
import { OFFLINE_CODE, UNREACHABLE_CODE } from '@/networks/network/networkErrors';
import { clearTokens } from '@/utils/storage';
import authReducer from '@/store/authSlice';

const me = {
  user: { id: 'u1', email: 'admin@example.com', username: null, displayName: 'Admin', role: 'super_admin' },
} as unknown as Awaited<ReturnType<typeof authMe>>;

/** The page's path, so a test can see where Sign out went. */
function Probe() {
  return <p data-testid="probe">{useLocation().pathname}</p>;
}

const renderGate = () => {
  const redux = configureStore({ reducer: { auth: authReducer } });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <Provider store={redux}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <SessionGate>
            <p>Signed-in page</p>
          </SessionGate>
          <Probe />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
  return { store: redux };
};

const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  store.access = 'access-1';
  reconnect.fn = null;
  reconnect.connection = 'online';
});
afterEach(() => {
  vi.useRealTimers();
});

describe('SessionGate boot', () => {
  it('opens when the session checks out, with a 10 s limit on the check', async () => {
    vi.mocked(authMe).mockResolvedValueOnce(me);
    renderGate();
    await settle();
    expect(screen.getByText('Signed-in page')).toBeTruthy();
    expect(vi.mocked(authMe).mock.calls[0][0]).toMatchObject({ timeout: 10_000 });
  });

  it('signs out when FinMatrix refused the session (the interceptor ended it)', async () => {
    vi.mocked(authMe).mockImplementationOnce(async () => {
      store.access = null;
      throw new ApiError('Your session expired. Please sign in again.', 'SESSION_EXPIRED', 401);
    });
    const { store: redux } = renderGate();
    await settle();
    expect(redux.getState().auth.status).toBe('anonymous');
    expect(screen.getByText('Signed-in page')).toBeTruthy();
  });

  it('signs out on a final 4xx, such as a suspended account', async () => {
    vi.mocked(authMe).mockRejectedValueOnce(new ApiError('Suspended', 'ACCOUNT_SUSPENDED', 403));
    const { store: redux } = renderGate();
    await settle();
    expect(clearTokens).toHaveBeenCalled();
    expect(redux.getState().auth.status).toBe('anonymous');
  });

  it.each([
    ['no answer', new ApiError("Can't reach FinMatrix right now.", UNREACHABLE_CODE)],
    ['a 503', new ApiError("Can't reach FinMatrix right now.", UNREACHABLE_CODE, 503)],
    ['a 500', new ApiError('Something went wrong', 'INTERNAL', 500)],
    ['a 429', new ApiError('Too many requests', 'THROTTLED', 429)],
    ['a 408', new ApiError('Timed out', 'TIMEOUT', 408)],
  ])('keeps the session on %s and says FinMatrix could not be reached', async (_label, error) => {
    vi.mocked(authMe).mockRejectedValueOnce(error);
    const { store: redux } = renderGate();
    await settle();
    expect(clearTokens).not.toHaveBeenCalled();
    expect(store.access).toBe('access-1');
    expect(redux.getState().auth.status).toBe('unknown');
    expect(screen.getByText("Can't reach FinMatrix")).toBeTruthy();
    expect(screen.getByText(/still signed in/)).toBeTruthy();
    expect(screen.queryByText('Signed-in page')).toBeNull();
  });

  it('says "offline" when the browser is', async () => {
    reconnect.connection = 'offline';
    vi.mocked(authMe).mockRejectedValueOnce(new ApiError('No internet connection.', OFFLINE_CODE));
    renderGate();
    await settle();
    expect(screen.getByText("You're offline")).toBeTruthy();
  });

  it('Try again opens FinMatrix once the check passes', async () => {
    vi.mocked(authMe)
      .mockRejectedValueOnce(new ApiError("Can't reach FinMatrix right now.", UNREACHABLE_CODE))
      .mockResolvedValueOnce(me);
    renderGate();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    await settle();
    expect(screen.getByText('Signed-in page')).toBeTruthy();
  });

  it('checks again by itself when the connection comes back', async () => {
    vi.mocked(authMe)
      .mockRejectedValueOnce(new ApiError("Can't reach FinMatrix right now.", UNREACHABLE_CODE))
      .mockResolvedValueOnce(me);
    renderGate();
    await settle();
    expect(reconnect.fn).toBeTypeOf('function');
    act(() => reconnect.fn!());
    await settle();
    expect(screen.getByText('Signed-in page')).toBeTruthy();
  });

  it('checks again on a timer: 5 s, then every 15 s', async () => {
    vi.useFakeTimers();
    vi.mocked(authMe).mockRejectedValue(new ApiError('Something went wrong', 'INTERNAL', 500));
    renderGate();
    await settle();
    expect(authMe).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(authMe).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_000);
    });
    expect(authMe).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(authMe).toHaveBeenCalledTimes(3);
  });

  it('Sign out leaves for the sign-in page', async () => {
    vi.mocked(authMe).mockRejectedValueOnce(new ApiError('Something went wrong', 'INTERNAL', 500));
    const { store: redux } = renderGate();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /Sign out/ }));
    await settle();
    expect(authSignOut).toHaveBeenCalledTimes(1);
    expect(redux.getState().auth.status).toBe('anonymous');
    expect(screen.getByTestId('probe').textContent).toBe('/login');
  });
});
