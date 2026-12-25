// @vitest-environment jsdom
// Applications for full access: the list leaves testers out unless chosen,
// and the detail page decides through the decision the server names — the
// company for a sign-up, the review-queue submission for an activation.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apps = vi.hoisted(() => ({
  listApplications: vi.fn(),
  getApplicationCounts: vi.fn(),
  getApplication: vi.fn(),
  setCompanyLabels: vi.fn(),
}));
const launch = vi.hoisted(() => ({
  approveCompany: vi.fn(),
  rejectCompany: vi.fn(),
  approveSubmission: vi.fn(),
  rejectSubmission: vi.fn(),
  getOfferedPlans: vi.fn(),
}));
vi.mock('@/networks/superAdmin/applicationsNetwork', () => apps);
vi.mock('@/networks/superAdmin/launchAdminNetwork', () => launch);
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import type { ApplicationDetail, ApplicationRow } from '@/networks/superAdmin/applicationsNetwork';
import { ApplicationDetailPage } from '../ApplicationDetailPage';
import { ApplicationsPage } from '../ApplicationsPage';

const at = (route: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/applications" element={<ApplicationsPage />} />
          <Route path="/applications/:id" element={<ApplicationDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const row: ApplicationRow = {
  id: 'a1',
  companyId: 'c1',
  companyName: 'Lahore Mart',
  businessName: 'Lahore Mart (Pvt) Ltd',
  accountLabel: 'unreviewed',
  accountLabelText: 'Not reviewed',
  path: 'signup',
  stage: 'at_signup',
  stageLabel: 'At sign-up',
  status: 'submitted',
  requestedPlan: 'warehouse_scale_1yr',
  requestedPlanLabel: 'Warehouse Scale — 1 year',
  detailsGiven: true,
  sizeSummary: '6–20 people · 2–5 locations',
  volumeSummary: '50–200 invoices a month · Excel',
  contactName: 'Bilal Ahmed',
  contactPhone: '+923001234567',
  ownerName: 'Bilal',
  ownerEmail: 'bilal@example.com',
  createdAt: '2026-12-24T05:00:00.000Z',
  decidedAt: null,
};

const detail = (over: Partial<ApplicationDetail> = {}): ApplicationDetail => ({
  application: {
    id: 'a1',
    path: 'signup',
    stage: 'at_signup',
    stageLabel: 'At sign-up',
    status: 'submitted',
    requestedPlan: 'warehouse_scale_1yr',
    requestedPlanLabel: 'Warehouse Scale — 1 year',
    note: 'We run three shops.',
    detailsGiven: true,
    submissionId: null,
    contact: { name: 'Bilal Ahmed', role: 'Owner', phone: '+923001234567', email: 'bilal@example.com', time: 'Morning' },
    sections: [
      { key: 'business', title: 'Business', lines: [{ label: 'Industry', value: 'Wholesale' }, { label: 'Tax ID', value: null }] },
      { key: 'size', title: 'Size', lines: [{ label: 'People', value: '6–20' }] },
      { key: 'volume', title: 'Volume and current system', lines: [{ label: 'Current system', value: 'Excel, Paper' }] },
      { key: 'contact', title: 'Contact', lines: [{ label: 'Name', value: 'Bilal Ahmed' }] },
    ],
    createdAt: '2026-12-24T05:00:00.000Z',
    updatedAt: '2026-12-24T05:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
  },
  company: {
    id: 'c1',
    name: 'Lahore Mart',
    industry: 'Wholesale',
    companyType: null,
    phone: null,
    email: null,
    taxId: null,
    address: null,
    status: 'pending_approval',
    rawStatus: 'pending_approval',
    createdAt: '2026-12-20T05:00:00.000Z',
    suspended: false,
    isDemo: false,
    accountLabel: 'unreviewed',
    accountLabelText: 'Not reviewed',
    customerVerifiedAt: null,
    owner: { id: 'u1', name: 'Bilal', email: 'bilal@example.com', phone: '+923001234567', emailVerified: true },
  },
  evidence: {
    daysSinceSignup: 4,
    trial: null,
    plan: null,
    lastActiveAt: null,
    activeDaysLast30: 3,
    activeMinutesLast30: 95,
    members: 2,
    invoices: 14,
    customers: 6,
    items: 30,
    fromDemo: false,
  },
  trialEligibility: { eligible: true, reason: null, message: null },
  decision: { kind: 'company', id: 'c1' },
  history: [],
  ...over,
});

beforeEach(() => {
  for (const f of [...Object.values(apps), ...Object.values(launch)]) f.mockReset();
  apps.getApplicationCounts.mockResolvedValue({
    submitted: 1,
    submittedReal: 0,
    submittedUnreviewed: 1,
    submittedTesters: 7,
    approved: 3,
    rejected: 2,
  });
  apps.listApplications.mockResolvedValue({
    status: 'submitted',
    label: 'customers',
    items: [row],
    pagination: { page: 1, limit: 20, total: 1, pages: 1 },
  });
  launch.getOfferedPlans.mockResolvedValue([{ key: 'warehouse_scale_1yr', label: 'Warehouse Scale — 1 year' }]);
  launch.approveCompany.mockResolvedValue({});
  launch.approveSubmission.mockResolvedValue({});
  launch.rejectCompany.mockResolvedValue({});
  launch.rejectSubmission.mockResolvedValue({});
});

describe('Applications list', () => {
  it('starts on new applications with testers left out, and says what each business told us', async () => {
    at('/applications');
    expect(await screen.findByText('Lahore Mart')).toBeInTheDocument();
    expect(apps.listApplications).toHaveBeenCalledWith(expect.objectContaining({ status: 'submitted', label: 'customers' }));
    expect(screen.getByText('6–20 people · 2–5 locations')).toBeInTheDocument();
    expect(screen.getByText('50–200 invoices a month · Excel')).toBeInTheDocument();
    expect(screen.getByText('Bilal Ahmed')).toBeInTheDocument();
    expect(screen.getByText('Not reviewed')).toBeInTheDocument();
    expect(await screen.findByText('Testers (7)')).toBeInTheDocument();
  });

  it('the Testers chip asks for them; Approved asks for decided ones', async () => {
    at('/applications');
    fireEvent.click(await screen.findByRole('button', { name: /^Testers/ }));
    await waitFor(() => expect(apps.listApplications).toHaveBeenLastCalledWith(expect.objectContaining({ label: 'tester' })));
    fireEvent.click(screen.getByRole('button', { name: /^Approved/ }));
    await waitFor(() =>
      expect(apps.listApplications).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'approved', label: 'tester' })),
    );
  });

  it('an application from an older app says details were not given', async () => {
    apps.listApplications.mockResolvedValue({
      status: 'submitted',
      label: 'customers',
      items: [{ ...row, detailsGiven: false, sizeSummary: null, volumeSummary: null }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    at('/applications');
    expect(await screen.findByText('Details not given')).toBeInTheDocument();
  });
});

describe('Application detail', () => {
  it('shows the answers, the evidence and ways to reach the contact', async () => {
    apps.getApplication.mockResolvedValue(detail());
    at('/applications/a1');
    expect(await screen.findByRole('heading', { name: 'Lahore Mart' })).toBeInTheDocument();
    expect(screen.getByText('Excel, Paper')).toBeInTheDocument();
    // A blank answer reads as not given, never as an empty cell.
    expect(screen.getByText('Not given')).toBeInTheDocument();
    expect(screen.getByText('We run three shops.')).toBeInTheDocument();
    expect(screen.getByText('14 invoices · 6 customers · 30 items')).toBeInTheDocument();
    expect(screen.getByText('3 days, 95 min in the last 30 days')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call/ })).toHaveAttribute('href', 'tel:+923001234567');
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/923001234567');
    expect(screen.getByRole('link', { name: /Email/ })).toHaveAttribute('href', 'mailto:bilal@example.com');
    expect(screen.getByText('It can also be approved as a free trial.')).toBeInTheDocument();
  });

  it('a sign-up is approved on the company, with the plan they asked for', async () => {
    apps.getApplication.mockResolvedValue(detail());
    at('/applications/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /As a free trial/ })).toBeInTheDocument();
    await within(dialog).findByText('Warehouse Scale — 1 year');
    fireEvent.click(within(dialog).getByRole('button', { name: '1 year' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(launch.approveCompany).toHaveBeenCalledWith('c1', expect.objectContaining({ plan: 'warehouse_scale_1yr' })),
    );
    expect(launch.approveSubmission).not.toHaveBeenCalled();
  });

  it('an activation is approved on its submission; a past end date is refused before sending', async () => {
    apps.getApplication.mockResolvedValue(
      detail({ decision: { kind: 'submission', id: 's1' }, trialEligibility: null }),
    );
    at('/applications/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('radio', { name: /As a free trial/ })).toBeNull();
    await within(dialog).findByText('Warehouse Scale — 1 year');
    fireEvent.change(within(dialog).getByLabelText('End date'), { target: { value: '2020-01-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/after the start date|in the future/i);
    expect(launch.approveSubmission).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '1 year' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(launch.approveSubmission).toHaveBeenCalledWith('s1', expect.objectContaining({ plan: 'warehouse_scale_1yr' })),
    );
  });

  it('rejecting needs a reason, and a suggested one can be picked', async () => {
    apps.getApplication.mockResolvedValue(detail({ decision: { kind: 'submission', id: 's1' } }));
    at('/applications/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Duplicate registration' }));
    fireEvent.click(confirm);
    await waitFor(() => expect(launch.rejectSubmission).toHaveBeenCalledWith('s1', 'Duplicate registration'));
  });

  it('a decided application offers no decision, and says how it went', async () => {
    apps.getApplication.mockResolvedValue(
      detail({
        decision: null,
        application: {
          ...detail().application,
          status: 'approved',
          decidedAt: '2026-12-24T09:00:00.000Z',
          decisionNote: 'Warehouse Scale until 24 Dec 2027.',
        },
      }),
    );
    at('/applications/a1');
    expect(await screen.findByText(/Warehouse Scale until 24 Dec 2027\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('the label is set from the page', async () => {
    apps.getApplication.mockResolvedValue(detail());
    apps.setCompanyLabels.mockResolvedValue({ label: 'tester', labelText: 'Tester', updated: 1, unchanged: 0, missing: [] });
    at('/applications/a1');
    fireEvent.click(await screen.findByRole('button', { name: 'Tester' }));
    await waitFor(() => expect(apps.setCompanyLabels).toHaveBeenCalledWith(['c1'], 'tester'));
  });
});
