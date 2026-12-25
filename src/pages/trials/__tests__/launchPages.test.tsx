// @vitest-environment jsdom
// The launch pages: trials starting in their review window (Start now, Hold),
// held-trial decisions, the demo drawer's moves, the company's label and
// applications, and the delete dialog's typed confirmation.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({
  listTrials: vi.fn(),
  getTrialCounts: vi.fn(),
  approveSubmission: vi.fn(),
  rejectSubmission: vi.fn(),
  approveCompany: vi.fn(),
  activateCompany: vi.fn(),
  reinstateCompany: vi.fn(),
  suspendCompany: vi.fn(),
  getOfferedPlans: vi.fn(),
  listDemoRequests: vi.fn(),
  getDemoRequest: vi.fn(),
  setDemoStatus: vi.fn(),
  scheduleDemo: vi.fn(),
  addDemoNote: vi.fn(),
  linkDemoCompany: vi.fn(),
  sendDemoTrialInvite: vi.fn(),
  exportDemoCsv: vi.fn(),
  getTrialClaims: vi.fn(),
  getDeletionPreview: vi.fn(),
  deleteCompany: vi.fn(),
  getDeletionJob: vi.fn(),
  extendTrial: vi.fn(),
  endTrial: vi.fn(),
  grantTrial: vi.fn(),
}));
const apps = vi.hoisted(() => ({
  holdTrial: vi.fn(),
  setCompanyLabels: vi.fn(),
  getCompanyApplications: vi.fn(),
}));
vi.mock('@/networks/superAdmin/launchAdminNetwork', () => net);
vi.mock('@/networks/superAdmin/applicationsNetwork', () => apps);
vi.mock('@/networks/superAdmin/platformNetwork', () => ({ updateCompanyStatus: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { CompanyLaunchPanel } from '@/features/launch/CompanyLaunchPanel';
import type { CompanyDetail } from '@/models/platform';
import { DemoRequestsPage } from '@/pages/demos/DemoRequestsPage';
import { TrialsPage } from '@/pages/trials/TrialsPage';

const wrap = (ui: ReactElement, route = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

const trialRow = {
  companyId: 'c1',
  companyName: 'Lahore Mart',
  ownerId: 'u1',
  ownerName: 'Bilal',
  ownerEmail: 'bilal@example.com',
  ownerEmailVerified: true,
  phone: '+923001234567',
  businessType: 'Wholesale',
  status: 'pending_approval',
  isDemo: false,
  fromDemo: true,
  autoApproved: false,
  startedAt: null,
  endsAt: null,
  daysLeft: null,
  plan: 'free',
  planLabel: 'Free',
  requestedPlan: null,
  requestedPlanLabel: null,
  approvalNote: null,
  submittedAt: '2026-11-26T05:00:00.000Z',
  submissionId: 's1',
  holdReason: '4 attempts from one network in 24 hours',
  activationRequestedPlan: null,
  activationRequestedPlanLabel: null,
  activationNote: null,
  matchedClaims: [],
};

beforeEach(() => {
  for (const f of Object.values(net)) f.mockReset();
  for (const f of Object.values(apps)) f.mockReset();
  apps.getCompanyApplications.mockResolvedValue([]);
  apps.holdTrial.mockResolvedValue({ submissionId: 's1', companyId: 'c1', held: true, holdReason: null });
  net.getTrialCounts.mockResolvedValue({
    activeTrials: 4,
    trialsEndingIn7Days: 1,
    heldTrials: 1,
    startingTrials: 2,
    approvalRequests: 0,
    activationRequests: 0,
  });
  net.listTrials.mockResolvedValue({ view: 'held', items: [trialRow], pagination: { page: 1, limit: 20, total: 1, pages: 1 } });
  net.getOfferedPlans.mockResolvedValue([{ key: 'warehouse_scale_1yr', label: 'Warehouse Scale — 1 year' }]);
  net.approveSubmission.mockResolvedValue({});
  net.rejectSubmission.mockResolvedValue({});
  net.getTrialClaims.mockResolvedValue([]);
});

describe('Trials — starting soon', () => {
  const startsAt = new Date(Date.now() + 12 * 60_000 + 5_000).toISOString();
  const starting = { ...trialRow, status: 'pending_approval', fromDemo: false, holdReason: null, startsAt, accountLabel: 'unreviewed' };

  beforeEach(() => {
    net.listTrials.mockResolvedValue({ view: 'starting', items: [starting], pagination: { page: 1, limit: 20, total: 1, pages: 1 } });
  });

  it('is the first tab: when each trial starts, with no note when nothing is unusual', async () => {
    wrap(<TrialsPage />, '/trials');
    expect(await screen.findByText('in 13 min')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Note' })).not.toBeInTheDocument();
    expect(screen.getByText('Starting soon (2)')).toBeInTheDocument();
    expect(net.listTrials).toHaveBeenCalledWith(expect.objectContaining({ view: 'starting' }));
  });

  it('shows a risk note under the company name', async () => {
    net.listTrials.mockResolvedValue({
      view: 'starting',
      items: [{ ...starting, holdReason: 'more than 3 trial attempts from this network in 24 hours' }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    wrap(<TrialsPage />, '/trials?view=starting');
    expect(await screen.findByText('More than 3 trial attempts from this network in 24 hours')).toBeInTheDocument();
  });

  it('Start now approves the submission at once', async () => {
    wrap(<TrialsPage />, '/trials?view=starting');
    fireEvent.click(await screen.findByRole('button', { name: 'Start now' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Start now' }));
    await waitFor(() => expect(net.approveSubmission).toHaveBeenCalledWith('s1'));
  });

  it('Hold stops it starting by itself, with an optional note', async () => {
    wrap(<TrialsPage />, '/trials?view=starting');
    fireEvent.click(await screen.findByRole('button', { name: 'Hold' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText(/note for the team/i), { target: { value: 'Call first' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hold' }));
    await waitFor(() => expect(apps.holdTrial).toHaveBeenCalledWith('s1', 'Call first'));
    expect(net.approveSubmission).not.toHaveBeenCalled();
  });

  it('a soft risk note shows beside the time', async () => {
    net.listTrials.mockResolvedValue({
      view: 'starting',
      items: [{ ...starting, holdReason: '4 attempts from one network in 24 hours' }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    wrap(<TrialsPage />, '/trials?view=starting');
    expect(await screen.findByText('4 attempts from one network in 24 hours')).toBeInTheDocument();
  });

  it('old approval and activation links land on Applications', async () => {
    for (const view of ['approvals', 'activations']) {
      const { unmount } = render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={[`/trials?view=${view}`]}>
            <Routes>
              <Route path="/trials" element={<TrialsPage />} />
              <Route path="/applications" element={<p>Applications page</p>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(await screen.findByText('Applications page')).toBeInTheDocument();
      unmount();
    }
    expect(net.listTrials).not.toHaveBeenCalled();
  });
});

describe('Trials — held trials', () => {
  it("switching tabs never shows the last tab's rows under the new tab's buttons", async () => {
    wrap(<TrialsPage />, '/trials?view=held');
    await screen.findByText('Lahore Mart');
    // The active list never answers: while it loads, no held row may sit
    // under another tab's buttons.
    net.listTrials.mockReturnValue(new Promise(() => undefined));
    fireEvent.click(screen.getByRole('button', { name: /^Active/ }));
    await waitFor(() => expect(screen.queryByText('Lahore Mart')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('shows why it was held, from a demo, and approves the submission', async () => {
    wrap(<TrialsPage />, '/trials?view=held');
    expect(await screen.findByText('4 attempts from one network in 24 hours')).toBeInTheDocument();
    expect(screen.getByText('From demo')).toBeInTheDocument();
    expect(screen.getByText('Held (1)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(net.approveSubmission).toHaveBeenCalledWith('s1'));
  });

  it('rejects with a reason, and can block future trials', async () => {
    wrap(<TrialsPage />, '/trials?view=held');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Same phone as a refused account' } });
    fireEvent.click(within(dialog).getByLabelText(/block future trials/i));
    fireEvent.click(confirm);
    await waitFor(() => expect(net.rejectSubmission).toHaveBeenCalledWith('s1', 'Same phone as a refused account', true));
  });

  it('a tester is marked on its row', async () => {
    net.listTrials.mockResolvedValue({
      view: 'held',
      items: [{ ...trialRow, accountLabel: 'tester' }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    });
    wrap(<TrialsPage />, '/trials?view=held');
    expect(await screen.findByText('Tester')).toBeInTheDocument();
  });
});

describe("A company's label and applications", () => {
  const company = {
    id: 'c9',
    name: 'Karachi Traders',
    isTrial: false,
    trialConvertedAt: null,
    subscriptionExpiryDate: null,
    subscriptionPlan: 'free',
    isDemo: false,
    accountLabel: 'unreviewed',
  } as unknown as CompanyDetail;

  it('marks it as a real business in one tap', async () => {
    apps.setCompanyLabels.mockResolvedValue({ label: 'real', labelText: 'Real business', updated: 1, unchanged: 0, missing: [] });
    wrap(<CompanyLaunchPanel company={company} />);
    const card = screen.getByTestId('label-card');
    fireEvent.click(within(card).getByRole('button', { name: 'Real business' }));
    await waitFor(() => expect(apps.setCompanyLabels).toHaveBeenCalledWith(['c9'], 'real'));
  });

  it('tapping the current label sends nothing', async () => {
    wrap(<CompanyLaunchPanel company={company} />);
    fireEvent.click(within(screen.getByTestId('label-card')).getByRole('button', { name: 'Not reviewed' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(apps.setCompanyLabels).not.toHaveBeenCalled();
  });

  it('lists its applications, each opening its page', async () => {
    apps.getCompanyApplications.mockResolvedValue([
      {
        id: 'a1',
        path: 'activation',
        stage: 'during_trial',
        stageLabel: 'During the trial',
        status: 'submitted',
        requestedPlanLabel: 'Warehouse Scale — 1 year',
        detailsGiven: true,
        sizeSummary: '6–20 people · 1 location',
        createdAt: '2026-12-20T05:00:00.000Z',
        decidedAt: null,
      },
    ]);
    wrap(<CompanyLaunchPanel company={company} />);
    const link = await screen.findByRole('link', { name: /During the trial/ });
    expect(link).toHaveAttribute('href', '/applications/a1');
    expect(screen.getByText('6–20 people · 1 location')).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
  });
});

describe('Demo requests drawer', () => {
  const demo = {
    id: 'd1',
    createdAt: '2026-11-25T05:00:00.000Z',
    status: 'new' as const,
    fullName: 'Ayesha Khan',
    businessName: 'Khan Traders',
    phone: '+923001234567',
    email: 'ayesha@example.com',
    city: 'Lahore',
    businessType: 'retail',
    teamSize: null,
    currentSystem: 'tally',
    preferredSlotAt: '2026-11-27T05:00:00.000Z',
    message: null,
    utm: { source: 'facebook' },
    referrer: null,
    landingPath: '/book-demo',
    source: 'web',
    scheduledAt: null,
    meetingLink: null,
    assignedTo: null,
    lostReason: null,
    convertedCompanyId: null,
    convertedAt: null,
    inviteSentAt: null,
    reminderSentAt: null,
  };

  it('offers only the moves the pipeline allows; lost needs a reason; call and WhatsApp links', async () => {
    net.listDemoRequests.mockResolvedValue({ items: [demo], counts: { new: 1 }, pagination: { page: 1, limit: 25, total: 1, pages: 1 } });
    net.getDemoRequest.mockResolvedValue({ ...demo, notes: [], history: [], suggestedCompanies: [] });
    net.setDemoStatus.mockResolvedValue(demo);
    wrap(<DemoRequestsPage />, '/demo-requests');
    fireEvent.click(await screen.findByText('Khan Traders'));
    const drawer = await screen.findByTestId('demo-drawer');
    await within(drawer).findByText('Ayesha Khan');
    expect(within(drawer).getByRole('link', { name: /whatsapp/i })).toHaveAttribute('href', 'https://wa.me/923001234567');
    expect(within(drawer).getByRole('button', { name: 'Contacted' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Completed' })).not.toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Mark lost' })).toBeDisabled();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Contacted' }));
    await waitFor(() => expect(net.setDemoStatus).toHaveBeenCalledWith('d1', 'contacted'));
  });
});

describe('Deleting a company', () => {
  const company = {
    id: 'c9',
    name: 'Karachi Traders',
    isTrial: false,
    trialConvertedAt: null,
    subscriptionExpiryDate: null,
    subscriptionPlan: 'warehouse_scale_1yr',
    isDemo: false,
  } as unknown as CompanyDetail;

  it('shows what goes, needs a reason and the exact name, and keeps the trial used by default', async () => {
    net.getDeletionPreview.mockResolvedValue({
      companyId: 'c9',
      companyName: 'Karachi Traders',
      isDemo: false,
      rowCounts: { invoices: 120, customers: 40 },
      totalRows: 160,
      files: 3,
      postedEntries: 90,
      finalBackup: true,
      usersDeleted: 2,
      membershipsRemoved: 1,
      allowNewTrialDefault: false,
    });
    net.deleteCompany.mockResolvedValue({ id: 'j1', status: 'pending' });
    net.getDeletionJob.mockResolvedValue({ id: 'j1', status: 'pending' });
    wrap(<CompanyLaunchPanel company={company} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete company…' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByTestId('deletion-preview')).toHaveTextContent('final backup is kept for 30 days');
    const confirm = within(dialog).getByRole('button', { name: 'Delete permanently' });
    expect(within(dialog).getByLabelText(/allow a new free trial/i)).not.toBeChecked();
    fireEvent.change(within(dialog).getByLabelText('Reason (audited)'), { target: { value: 'Owner asked in writing' } });
    fireEvent.change(within(dialog).getByLabelText('Type Karachi Traders to confirm'), { target: { value: 'karachi traders' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Type Karachi Traders to confirm'), { target: { value: 'Karachi Traders' } });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(net.deleteCompany).toHaveBeenCalledWith('c9', {
        confirmName: 'Karachi Traders',
        reason: 'Owner asked in writing',
        allowNewTrial: false,
      }),
    );
    expect(await within(dialog).findByTestId('deletion-progress')).toBeInTheDocument();
  });

  // A real company is locked now and deleted after 30 days: the dialog says
  // when, and ends on that, not on a progress bar.
  it('schedules a real company for deletion and says when it goes', async () => {
    net.getDeletionPreview.mockResolvedValue({
      companyId: 'c9',
      companyName: 'Karachi Traders',
      isDemo: false,
      rowCounts: { invoices: 120 },
      totalRows: 120,
      files: 0,
      postedEntries: 90,
      finalBackup: true,
      usersDeleted: 1,
      membershipsRemoved: 0,
      allowNewTrialDefault: false,
      graceDays: 30,
      deleteOn: '2027-01-24T00:00:00.000Z',
    });
    net.deleteCompany.mockResolvedValue({ id: 'j2', status: 'scheduled', purgeAfter: '2027-01-24T00:00:00.000Z' });
    net.getDeletionJob.mockClear();
    wrap(<CompanyLaunchPanel company={company} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete company…' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByTestId('deletion-preview')).toHaveTextContent('deleted on 24 Jan 2027');
    fireEvent.change(within(dialog).getByLabelText('Reason (audited)'), { target: { value: 'Owner asked in writing' } });
    fireEvent.change(within(dialog).getByLabelText('Type Karachi Traders to confirm'), { target: { value: 'Karachi Traders' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Schedule deletion' }));

    expect(await within(dialog).findByTestId('deletion-scheduled')).toHaveTextContent(
      'Karachi Traders is locked now and will be deleted on 24 Jan 2027.',
    );
    expect(net.getDeletionJob).not.toHaveBeenCalled();
  });

  it('offers no Delete while a deletion is waiting: the notice above offers Restore', () => {
    wrap(
      <CompanyLaunchPanel
        company={
          {
            ...company,
            deletion: {
              id: 'j2',
              status: 'scheduled',
              purgeAfter: '2027-01-24T00:00:00.000Z',
              reason: 'Owner asked',
              requestedAt: '2026-12-25T00:00:00.000Z',
              error: null,
            },
          } as unknown as CompanyDetail
        }
      />,
    );
    expect(screen.queryByRole('button', { name: 'Delete company…' })).not.toBeInTheDocument();
  });
});
