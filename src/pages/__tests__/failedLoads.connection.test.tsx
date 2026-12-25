// @vitest-environment jsdom
// ═══════════════════════════════════════════════════════
// FinMatrix Admin — pages whose load failed
// ═══════════════════════════════════════════════════════
// A failed load used to read as a fact: "No companies have registered yet.",
// "Nothing is waiting for a decision.", a row of zeros on the dashboard, and
// "Could not load this company … It may have been removed." for a company the
// connection merely failed to fetch. Each now says why it is empty, and a
// refetch that fails keeps what was already on screen.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const conn = vi.hoisted(() => ({ value: 'online' as string }));
vi.mock('@/hooks/useConnection', () => ({
  useConnection: () => conn.value,
  useOnReconnect: () => undefined,
}));

const getCompanies = vi.fn();
const getCompanyDetail = vi.fn();
const getPlatformStats = vi.fn();
vi.mock('@/networks/superAdmin/platformNetwork', () => ({
  getCompanies: (...a: unknown[]) => getCompanies(...a),
  getCompanyDetail: (...a: unknown[]) => getCompanyDetail(...a),
  getPlatformStats: (...a: unknown[]) => getPlatformStats(...a),
  updateCompanyStatus: vi.fn(),
}));
const offline = () => Promise.reject(new ApiError(OFFLINE_MESSAGE, OFFLINE_CODE));
vi.mock('@/networks/superAdmin/launchAdminNetwork', () => ({
  bulkCompanies: vi.fn(),
  getOfferedPlans: vi.fn().mockResolvedValue([]),
  getTrialCounts: vi.fn(() => offline()),
  listDemoRequests: vi.fn(() => offline()),
  getMigrationCounts: vi.fn(() => offline()),
}));
vi.mock('@/networks/superAdmin/submissionNetwork', () => ({
  getPlatformRevenue: vi.fn(() => offline()),
}));
vi.mock('@/networks/superAdmin/applicationsNetwork', () => ({
  listApplications: vi.fn(() => offline()),
  getApplicationCounts: vi.fn(() => offline()),
  setCompanyLabels: vi.fn(),
  getCompanyApplications: vi.fn(() => offline()),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ApiError } from '@/networks/network/apiHelpers';
import { OFFLINE_CODE, OFFLINE_MESSAGE } from '@/networks/network/networkErrors';
import { CompaniesPage } from '@/pages/companies/CompaniesPage';
import { CompanyDetailPage } from '@/pages/companies/CompanyDetailPage';
import { DashboardPage } from '@/pages/DashboardPage';

const renderAt = (route: string, path: string, element: React.ReactNode) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path} element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  conn.value = 'offline';
});

describe('Companies list', () => {
  it('offline: says so, never "No companies have registered yet."', async () => {
    getCompanies.mockImplementation(offline);
    renderAt('/companies', '/companies', <CompaniesPage />);
    expect(await screen.findByText(/You're offline. This loads by itself/)).toBeTruthy();
    expect(screen.queryByText(/No companies have registered yet/)).toBeNull();
    // Said once, in the table — not again in a banner above it.
    expect(screen.getAllByText(/You're offline/)).toHaveLength(1);
  });
});

describe('Company detail', () => {
  it('offline: the connection screen, not "It may have been removed."', async () => {
    getCompanyDetail.mockImplementation(offline);
    renderAt('/companies/c1', '/companies/:id', <CompanyDetailPage />);
    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.queryByText(/may have been removed/)).toBeNull();
  });

  it('a 404 is "Company not found"', async () => {
    conn.value = 'online';
    getCompanyDetail.mockRejectedValue(new ApiError('Company not found', 'COMPANY_NOT_FOUND', 404));
    renderAt('/companies/c1', '/companies/:id', <CompanyDetailPage />);
    expect(await screen.findByText('Company not found')).toBeTruthy();
  });
});

describe('Dashboard', () => {
  it('offline: dashes, not zeros, and no "Nothing is waiting"', async () => {
    getPlatformStats.mockImplementation(offline);
    getCompanies.mockImplementation(offline);
    renderAt('/dashboard', '/dashboard', <DashboardPage />);
    await waitFor(() => expect(screen.getByText('The queue could not be checked.')).toBeTruthy());
    expect(screen.queryByText('Nothing is waiting for a decision.')).toBeNull();
    expect(screen.queryByText(/All caught up/)).toBeNull();
    expect(screen.queryByText(/No companies have registered yet/)).toBeNull();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(6);
    expect(screen.queryByText(/^0$/)).toBeNull();
  });
});
