/**
 * @vitest-environment jsdom
 */
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// A sign-in the connection stopped said so in red, as if the details were
// wrong, and cleared the password. The details were never checked: it is now a
// notice in the top strip's words that goes by itself on reconnect.

const reconnect = vi.hoisted(() => ({ fn: null as null | (() => void) }));
vi.mock('@/hooks/useConnection', () => ({
  useConnection: () => 'online',
  useOnReconnect: (fn: () => void) => {
    reconnect.fn = fn;
  },
}));
vi.mock('@/networks/auth/authNetwork', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/networks/auth/authNetwork')>()),
  authLogin: vi.fn(),
}));

import { AuthError, authLogin } from '@/networks/auth/authNetwork';
import { OFFLINE_CODE, OFFLINE_MESSAGE, UNREACHABLE_CODE, UNREACHABLE_MESSAGE } from '@/networks/network/networkErrors';
import LoginPage from '@/pages/auth/LoginPage';
import authReducer from '@/store/authSlice';

const renderLogin = () => {
  const redux = configureStore({ reducer: { auth: authReducer } });
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <Provider store={redux}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const signIn = () => {
  fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'admin@example.com' } });
  fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'secret-1' } });
  fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));
};

beforeEach(() => {
  vi.clearAllMocks();
  reconnect.fn = null;
});

describe('Admin sign-in when the connection stops it', () => {
  it('offline: a notice, not a red error, and the password stays', async () => {
    vi.mocked(authLogin).mockRejectedValueOnce(new AuthError(OFFLINE_MESSAGE, OFFLINE_CODE));
    renderLogin();
    signIn();
    expect(await screen.findByText('No internet connection')).toBeTruthy();
    expect(screen.getByText(/then sign in again/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByLabelText(/Password/i) as HTMLInputElement).value).toBe('secret-1');
  });

  it("FinMatrix not answering: says the details were not checked", async () => {
    vi.mocked(authLogin).mockRejectedValueOnce(new AuthError(UNREACHABLE_MESSAGE, UNREACHABLE_CODE));
    renderLogin();
    signIn();
    expect(await screen.findByText(/Your details were not checked/)).toBeTruthy();
  });

  it('the notice goes by itself when the connection is back', async () => {
    vi.mocked(authLogin).mockRejectedValueOnce(new AuthError(OFFLINE_MESSAGE, OFFLINE_CODE));
    renderLogin();
    signIn();
    await screen.findByText('No internet connection');
    act(() => reconnect.fn!());
    await waitFor(() => expect(screen.queryByText('No internet connection')).toBeNull());
  });

  it('wrong details are still said in red', async () => {
    vi.mocked(authLogin).mockRejectedValueOnce(new AuthError('Invalid email or password', 'INVALID_CREDENTIALS'));
    renderLogin();
    signIn();
    expect((await screen.findByRole('alert')).textContent).toContain('Invalid email or password');
  });
});
