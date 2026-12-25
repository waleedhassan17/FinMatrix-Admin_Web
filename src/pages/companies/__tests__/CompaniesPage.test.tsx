// @vitest-environment jsdom
// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Companies list
// ═══════════════════════════════════════════════════════
// The console only ever sent 'active' and 'rejected', so the Inactive filter
// chip listed a state nothing here could produce and nothing could undo. These
// assert that every state the filters can reach now has a way out of it, and
// that each action sends the status the server actually stores.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BILLING_DISABLED_BUILD } from '@/config/featureFlags';
import type { CompanyListItem } from '@/models/platform';

const getCompanies = vi.fn();
const updateCompanyStatus = vi.fn();
const suspendCompany = vi.fn();
const reinstateCompany = vi.fn();
const activateCompany = vi.fn();
const approveCompany = vi.fn();

vi.mock('@/networks/superAdmin/platformNetwork', () => ({
  getCompanies: (...a: unknown[]) => getCompanies(...a),
  updateCompanyStatus: (...a: unknown[]) => updateCompanyStatus(...a),
}));
vi.mock('@/networks/superAdmin/launchAdminNetwork', () => ({
  suspendCompany: (...a: unknown[]) => suspendCompany(...a),
  reinstateCompany: (...a: unknown[]) => reinstateCompany(...a),
  activateCompany: (...a: unknown[]) => activateCompany(...a),
  approveCompany: (...a: unknown[]) => approveCompany(...a),
  bulkCompanies: vi.fn(),
  getOfferedPlans: vi.fn().mockResolvedValue([{ key: 'warehouse_scale_1yr', label: 'Warehouse Scale — 1 year' }]),
}));
const setCompanyLabels = vi.fn();
vi.mock('@/networks/superAdmin/applicationsNetwork', () => ({
  setCompanyLabels: (...a: unknown[]) => setCompanyLabels(...a),
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { CompaniesPage } from '../CompaniesPage';
import { RealBusinessesPage } from '../RealBusinessesPage';

const company = (over: Partial<CompanyListItem>): CompanyListItem => ({
  id: 'c1',
  name: 'Karachi Traders',
  industry: 'Retail',
  email: 'owner@karachi.pk',
  phone: null,
  status: 'pending',
  rejectionReason: null,
  memberCount: 3,
  planName: null,
  createdAt: '2026-09-01T00:00:00.000Z',
  reviewedAt: null,
  isTrial: false,
  trialStartedAt: null,
  trialConvertedAt: null,
  ...over,
});

function renderPage(rows: CompanyListItem[], route = '/companies') {
  getCompanies.mockResolvedValue({
    data: rows,
    total: rows.length,
    page: 1,
    limit: 20,
    pages: 1,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <CompaniesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  getCompanies.mockReset();
  updateCompanyStatus.mockReset();
  updateCompanyStatus.mockResolvedValue({ id: 'c1', status: 'active' });
  for (const m of [suspendCompany, reinstateCompany, activateCompany, approveCompany]) {
    m.mockReset();
    m.mockResolvedValue({ id: 'c1' });
  }
});

describe('row actions', () => {
  it('offers approve and reject on a pending company', async () => {
    renderPage([company({ status: 'pending' })]);

    expect(await screen.findByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
  });

  // A company created but never submitted sits in the same queue and needs
  // the same decision. It used to fall through every check and be offered
  // "Reactivate".
  it('treats a never-submitted company as awaiting a decision, and says so', async () => {
    renderPage([company({ status: 'email_verified' })]);

    expect(await screen.findByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(screen.getByText('Not submitted')).toBeInTheDocument();
  });

  it('suspending needs a reason', async () => {
    renderPage([company({ status: 'active' })]);

    // Row action opens the confirm; the confirm is what actually mutates.
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Reason (sent to the owner)'), {
      target: { value: 'Chargeback dispute' },
    });
    fireEvent.click(confirm);

    await waitFor(() => expect(suspendCompany).toHaveBeenCalledWith('c1', 'Chargeback dispute'));
    expect(updateCompanyStatus).not.toHaveBeenCalled();
  });

  it('a company whose plan ended is put back on a plan, not "reactivated"', async () => {
    renderPage([company({ status: 'inactive' })]);

    fireEvent.click(await screen.findByRole('button', { name: 'Activate plan' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/restore as it was/i)).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate plan' }));

    await waitFor(() => expect(activateCompany).toHaveBeenCalledWith('c1', {}));
    // The badge says what happened to it, not the database word.
    expect(screen.getByText('Inactive', { selector: 'span' })).toBeInTheDocument();
  });

  it('reactivating a suspended company reinstates it', async () => {
    renderPage([company({ status: 'suspended', suspendedAt: '2026-11-20T00:00:00.000Z' })]);

    expect(await screen.findByText('Suspended', { selector: 'span' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate' }));

    await waitFor(() => expect(reinstateCompany).toHaveBeenCalledWith('c1'));
    expect(activateCompany).not.toHaveBeenCalled();
  });

  // A company waiting to be deleted is restored from its page or Deleted
  // accounts; reactivating it here would be refused by the server.
  it('a company scheduled for deletion shows the date and offers neither Reactivate nor Suspend', async () => {
    renderPage([
      company({
        status: 'suspended',
        suspendedAt: '2026-12-25T00:00:00.000Z',
        deletion: {
          id: 'd1',
          status: 'scheduled',
          purgeAfter: '2027-01-24T00:00:00.000Z',
          reason: 'Owner asked to close',
          requestedAt: '2026-12-25T00:00:00.000Z',
          error: null,
        },
      }),
    ]);

    expect(await screen.findByText('Deleting 24 Jan 2027')).toBeInTheDocument();
    expect(screen.getByText('Suspended', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reactivate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend' })).not.toBeInTheDocument();
  });

  it('approving needs a plan with an end date, or a trial — never a bare approval', async () => {
    renderPage([company({ status: 'pending', requestedPlan: 'warehouse_scale_1yr' })]);

    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText(/as a free trial/i));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(approveCompany).toHaveBeenCalledWith('c1', { asTrial: true }));
    expect(updateCompanyStatus).not.toHaveBeenCalled();
  });

  it('offers approve on a rejected company, so a rejection can be reconsidered', async () => {
    renderPage([company({ status: 'rejected' })]);

    expect(await screen.findByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('treats the server’s `suspended` with no suspension recorded as a lapsed plan', async () => {
    renderPage([company({ status: 'suspended' })]);

    expect(await screen.findByRole('button', { name: 'Activate plan' })).toBeInTheDocument();
  });
});

describe('finding a company', () => {
  it('shows the owner an administrator would contact', async () => {
    renderPage([company({ ownerName: 'Ayesha Khan', ownerEmail: 'ayesha@karachi.pk' })]);

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByText('ayesha@karachi.pk')).toBeInTheDocument();
  });

  it('searches from the URL, so a search is a link', async () => {
    renderPage([company({})], '/companies?q=karachi');

    await waitFor(() => expect(getCompanies).toHaveBeenCalled());
    expect(getCompanies.mock.calls[0][0].search).toBe('karachi');
  });

  it('searches as the reviewer types, once they pause', async () => {
    renderPage([company({})]);
    await waitFor(() => expect(getCompanies).toHaveBeenCalled());

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search companies' }), {
      target: { value: 'ayesha' },
    });

    await waitFor(() =>
      expect(getCompanies.mock.calls.some((c) => c[0].search === 'ayesha')).toBe(true),
    );
  });
});

// BILLING-DISABLED BUILD: nothing is sold, so trial markers and the trial
// filter would only ever describe history nobody acts on.
describe.runIf(BILLING_DISABLED_BUILD)('while billing is off', () => {
  it('shows no trial markers', async () => {
    renderPage([company({ status: 'active', isTrial: true })]);

    expect(await screen.findByText('Karachi Traders')).toBeInTheDocument();
    expect(screen.queryByText('On trial')).not.toBeInTheDocument();
  });

  it('ignores a trial filter left in an old link', async () => {
    renderPage([company({})], '/companies?trial=trial');

    await waitFor(() => expect(getCompanies).toHaveBeenCalled());
    expect(getCompanies.mock.calls[0][0].isTrial).toBeUndefined();
  });
});

describe.skipIf(BILLING_DISABLED_BUILD)('trial', () => {
  it('marks a company on a free trial', async () => {
    renderPage([company({ status: 'active', isTrial: true })]);

    expect(await screen.findByText('On trial')).toBeInTheDocument();
  });

  it('distinguishes a converted trial', async () => {
    renderPage([
      company({
        status: 'active',
        isTrial: true,
        trialConvertedAt: '2026-09-10T00:00:00.000Z',
      }),
    ]);

    expect(await screen.findByText('Converted')).toBeInTheDocument();
  });

  it('sends isTrial only when the trial filter is set', async () => {
    renderPage([company({})], '/companies?trial=trial');

    await waitFor(() => expect(getCompanies).toHaveBeenCalled());
    expect(getCompanies.mock.calls[0][0].isTrial).toBe(true);
  });
});

describe('filters', () => {
  it('sends no isTrial by default', async () => {
    renderPage([company({})]);

    await waitFor(() => expect(getCompanies).toHaveBeenCalled());
    expect(getCompanies.mock.calls[0][0].isTrial).toBeUndefined();
  });
});

describe('labels', () => {
  beforeEach(() => {
    setCompanyLabels.mockReset();
    setCompanyLabels.mockResolvedValue({ label: 'real', labelText: 'Real business', updated: 1, unchanged: 0, missing: [] });
  });

  it('the label chips filter on the server', async () => {
    renderPage([company({ status: 'active' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Testers' }));
    await waitFor(() => expect(getCompanies).toHaveBeenLastCalledWith(expect.objectContaining({ label: 'tester' })));
  });

  it('an older ?demo=only bookmark still lists the testers', async () => {
    renderPage([company({ status: 'active' })], '/companies?demo=only');
    await waitFor(() => expect(getCompanies).toHaveBeenCalledWith(expect.objectContaining({ label: 'tester' })));
  });

  it('ticked companies are marked as real businesses after a confirm', async () => {
    renderPage([company({ status: 'active', accountLabel: 'unreviewed' }), company({ id: 'c2', name: 'Multan Foods', status: 'active', accountLabel: 'tester' })]);
    await screen.findByText('Multan Foods');
    fireEvent.click(screen.getByLabelText('Select this page'));
    const bar = screen.getByTestId('bulk-bar');
    expect(within(bar).getByText('2 selected')).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Mark as real business' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Mark 2 companies as real businesses?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as real business' }));
    await waitFor(() => expect(setCompanyLabels).toHaveBeenCalledWith(['c1', 'c2'], 'real'));
  });

  it('bulk delete is only for testers, and a no-op mark is not offered', async () => {
    renderPage([company({ status: 'active', accountLabel: 'tester', isDemo: true }), company({ id: 'c2', name: 'Multan Foods', status: 'active', accountLabel: 'real' })]);
    fireEvent.click(await screen.findByLabelText('Select Karachi Traders'));
    const bar = screen.getByTestId('bulk-bar');
    expect(within(bar).getByRole('button', { name: 'Delete selected' })).toBeEnabled();
    expect(within(bar).queryByRole('button', { name: 'Mark as tester' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Select Multan Foods'));
    expect(within(bar).getByRole('button', { name: 'Delete selected' })).toBeDisabled();
    expect(within(bar).getByText('Bulk delete is only for testers.')).toBeInTheDocument();
  });

  it('Real businesses is this list fixed to them, without the label chips', async () => {
    getCompanies.mockResolvedValue({ data: [], total: 0, page: 1, limit: 20, pages: 1 });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/businesses?label=tester']}>
          <RealBusinessesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Real businesses' })).toBeInTheDocument();
    await waitFor(() => expect(getCompanies).toHaveBeenCalledWith(expect.objectContaining({ label: 'real' })));
    expect(screen.queryByRole('button', { name: 'Testers' })).toBeNull();
    expect(await screen.findByText(/No company is marked as a real business yet/)).toBeInTheDocument();
  });
});
