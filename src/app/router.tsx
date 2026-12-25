import { Suspense, useEffect } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  useRouteError,
} from 'react-router-dom';

import { Button } from '@/components/ui/Button';
import { BILLING_DISABLED_BUILD } from '@/config/featureFlags';
import {
  RedirectIfAuthenticated,
  RequireSuperAdmin,
  SessionGate,
} from '@/features/auth/SessionGate';
import { AppLayout } from '@/features/shell/AppLayout';
import { reportError } from '@/app/observability';
import { Spinner } from '@/components/ui/Spinner';
import { CONNECTION } from '@/config/connectionStrings';
import { ConnectionStrip } from '@/features/shell/ConnectionStrip';
import { useConnection, useOnReconnect } from '@/hooks/useConnection';
import { isChunkLoadError, isConnectivityError, OFFLINE_CODE } from '@/networks/network/networkErrors';

import {
  ActivityPage,
  AnalyticsPage,
  CompaniesPage,
  ResetPasswordPage,
  CompanyDetailPage,
  DashboardPage,
  LoginPage,
  NotFoundPage,
  PaymentsPage,
  PlansPage,
  SettingsPage,
  TrialsPage,
  ApplicationsPage,
  ApplicationDetailPage,
  RealBusinessesPage,
  DemoRequestsPage,
  MigrationsPage,
  UsersPage,
  DeletedAccountsPage,
} from './lazyPages';

function RouteFallback() {
  return (
    <div
      className="flex min-h-[calc(100vh-var(--connection-strip-h))] items-center justify-center bg-background"
      aria-busy="true"
    >
      <Spinner />
    </div>
  );
}

/**
 * lazyWithReload has already retried by the time anything reaches here. When
 * the connection is why (offline, or the site not answering), it kept its one
 * reload and this screen says so, then reloads by itself once the connection
 * is back. Otherwise recovery failed and Reload is the way on.
 */
function RouteError() {
  const error = useRouteError();
  const connection = useConnection();
  // A page's code that could not be fetched because of the connection: not a
  // bug, so worded as the connection and not reported.
  const connectionCase =
    isConnectivityError(error) || (isChunkLoadError(error) && connection !== 'online');
  const offline =
    connection === 'offline' || (error as { code?: unknown } | null)?.code === OFFLINE_CODE;

  useEffect(() => {
    if (connectionCase) return;
    reportError(error, { boundary: 'route' });
    // Once per error: the connection changing re-renders this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  // Back online: load the page that was asked for, by itself.
  useOnReconnect(() => {
    if (connectionCase) window.location.reload();
  });

  return (
    <div className="flex min-h-[calc(100vh-var(--connection-strip-h))] items-center justify-center bg-background p-lg">
      <div
        role={connectionCase ? 'status' : undefined}
        className="w-full max-w-form rounded-lg bg-surface p-xl text-center shadow-card"
      >
        <h1 className="text-h3 text-text-primary">
          {connectionCase
            ? offline
              ? CONNECTION.offlineTitle
              : CONNECTION.unreachableTitle
            : 'Something went wrong'}
        </h1>
        <p className="mt-xs text-body-sm text-text-secondary">
          {connectionCase ? CONNECTION.routeOfflineBody : 'The page could not be loaded.'}
        </p>
        {/* Offline it waits: a reload now would only open the browser's own
            offline page. */}
        <Button
          className="mt-lg"
          onClick={() => window.location.reload()}
          disabled={connection === 'offline'}
        >
          Reload
        </Button>
      </div>
    </div>
  );
}

/** Boot the session once, above everything that reads it. */
function Root() {
  return (
    <>
      {/* First, above everything a route draws: the sign-in screen, the boot
          screen and the shell all sit under it. */}
      <ConnectionStrip />
      <SessionGate>
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </SessionGate>
    </>
  );
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteError />,
    children: [
      // No public landing page: an internal console has no front door.
      { path: '/', element: <Navigate to="/dashboard" replace /> },
      {
        path: '/login',
        element: (
          <RedirectIfAuthenticated>
            <LoginPage />
          </RedirectIfAuthenticated>
        ),
      },
      // Outside the auth guard on purpose: someone who cannot sign in is
      // exactly who needs this page.
      { path: '/reset-password', element: <ResetPasswordPage /> },
      {
        element: (
          <RequireSuperAdmin>
            <AppLayout />
          </RequireSuperAdmin>
        ),
        errorElement: <RouteError />,
        children: [
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'companies', element: <CompaniesPage /> },
          { path: 'companies/:id', element: <CompanyDetailPage /> },
          { path: 'businesses', element: <RealBusinessesPage /> },
          { path: 'activity', element: <ActivityPage /> },
          { path: 'trials', element: <TrialsPage /> },
          { path: 'applications', element: <ApplicationsPage /> },
          { path: 'applications/:id', element: <ApplicationDetailPage /> },
          { path: 'demo-requests', element: <DemoRequestsPage /> },
          { path: 'migrations', element: <MigrationsPage /> },
          { path: 'users', element: <UsersPage /> },
          { path: 'deleted-accounts', element: <DeletedAccountsPage /> },
          // BILLING-DISABLED BUILD: the plan pages are routed away rather
          // than deleted — a bookmark lands on the dashboard, and flipping
          // the flag brings every page back untouched.
          {
            path: 'payments',
            element: BILLING_DISABLED_BUILD ? <Navigate to="/dashboard" replace /> : <PaymentsPage />,
          },
          {
            path: 'analytics',
            element: BILLING_DISABLED_BUILD ? <Navigate to="/dashboard" replace /> : <AnalyticsPage />,
          },
          {
            path: 'plans',
            element: BILLING_DISABLED_BUILD ? <Navigate to="/dashboard" replace /> : <PlansPage />,
          },
          { path: 'settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
