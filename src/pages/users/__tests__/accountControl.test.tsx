// @vitest-environment jsdom
// Account control in the console: suspend and reactivate people, delete them
// (scheduled for 30 days, or at once for someone who belongs only to tester
// companies), and Restore / Delete now on a scheduled deletion — on the Users
// page, the Deleted accounts page and the company page's notice.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({
  searchUsers: vi.fn(),
  suspendUser: vi.fn(),
  reinstateUser: vi.fn(),
  deleteUser: vi.fn(),
  restoreUserDeletion: vi.fn(),
  runUserDeletionNow: vi.fn(),
  restoreCompanyDeletion: vi.fn(),
  runCompanyDeletionNow: vi.fn(),
  listDeletedAccounts: vi.fn(),
  listScheduledDeletions: vi.fn(),
  downloadFinalBackup: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('@/networks/superAdmin/launchAdminNetwork', () => net);
vi.mock('sonner', () => ({ toast }));

import { CompanyDeletionNotice } from '@/features/accounts/deletion';
import { useDeletionActions } from '@/features/accounts/useDeletionActions';
import type { AdminUser } from '@/networks/superAdmin/launchAdminNetwork';
import { DeletedAccountsPage } from '@/pages/users/DeletedAccountsPage';
import { UsersPage } from '@/pages/users/UsersPage';

const wrap = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

/** Radix opens its menu from the keyboard in jsdom (no pointer events). */
async function chooseMore(label: RegExp | string, item: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: label }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

const user = (over: Partial<AdminUser>): AdminUser => ({
  id: 'u1',
  email: 'bilal@example.com',
  username: null,
  displayName: 'Bilal',
  phone: null,
  role: 'delivery',
  isActive: true,
  isEmailVerified: true,
  suspendedAt: null,
  suspensionReason: null,
  createdAt: '2026-10-01T00:00:00.000Z',
  memberships: [{ companyId: 'c1', companyName: 'Lahore Mart', role: 'delivery', isDemo: false }],
  deletion: null,
  ...over,
});

const scheduled = {
  id: 'd1',
  status: 'scheduled',
  purgeAfter: '2027-01-24T10:00:00.000Z',
  reason: 'Left the company',
  requestedAt: '2026-12-25T10:00:00.000Z',
  error: null,
};

beforeEach(() => {
  for (const f of Object.values(net)) f.mockReset();
  toast.success.mockReset();
  net.searchUsers.mockResolvedValue({ items: [], pagination: { page: 1, limit: 25, total: 0, pages: 1 } });
  net.listDeletedAccounts.mockResolvedValue([]);
  net.listScheduledDeletions.mockResolvedValue({ companies: [], users: [] });
});

const showUsers = (items: AdminUser[]) => {
  net.searchUsers.mockResolvedValue({ items, pagination: { page: 1, limit: 25, total: items.length, pages: 1 } });
  return wrap(<UsersPage />);
};

describe('Users — suspend and reactivate', () => {
  it('Suspend needs a reason; Reactivate is the way back', async () => {
    net.suspendUser.mockResolvedValue({});
    showUsers([user({})]);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Reason (audited)'), { target: { value: 'Chargeback' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(net.suspendUser).toHaveBeenCalledWith('u1', 'Chargeback'));
  });

  it('a suspended person shows Suspended and Reactivate (not "Reinstate")', async () => {
    net.reinstateUser.mockResolvedValue({});
    showUsers([user({ suspendedAt: '2026-12-20T00:00:00.000Z' })]);
    expect(await screen.findByText('Suspended')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reinstate' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reactivate' }));
    await waitFor(() => expect(net.reinstateUser).toHaveBeenCalledWith('u1'));
    expect(toast.success).toHaveBeenCalledWith('User reactivated', expect.anything());
  });
});

describe('Users — delete', () => {
  it('delete is behind More; a real person is scheduled, and the toast gives the date', async () => {
    net.deleteUser.mockResolvedValue({
      deleted: false,
      scheduled: true,
      userId: 'u1',
      deletion: { id: 'd1', status: 'scheduled', purgeAfter: '2027-01-24T10:00:00.000Z' },
    });
    showUsers([user({})]);
    await screen.findByText('Bilal');
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    await chooseMore('More actions for Bilal', 'Delete…');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('deleted after 30 days');
    const confirm = within(dialog).getByRole('button', { name: 'Schedule deletion' });
    fireEvent.change(within(dialog).getByLabelText('Reason (audited)'), { target: { value: 'Left the company' } });
    fireEvent.change(within(dialog).getByLabelText('Type bilal@example.com to confirm'), {
      target: { value: 'bilal@example.com' },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(net.deleteUser).toHaveBeenCalledWith('u1', {
        confirmEmail: 'bilal@example.com',
        reason: 'Left the company',
        allowNewTrial: false,
      }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Deletion scheduled', {
        description: 'bilal@example.com is locked now and will be deleted on 24 Jan 2027.',
      }),
    );
  });

  it('someone in tester companies only is deleted at once, and the dialog says so', async () => {
    showUsers([user({ memberships: [{ companyId: 'c2', companyName: 'QA Co', role: 'delivery', isDemo: true }] })]);
    await screen.findByText('Bilal');
    await chooseMore('More actions for Bilal', 'Delete…');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('deleted now');
    expect(within(dialog).getByRole('button', { name: 'Delete permanently' })).toBeInTheDocument();
  });

  it('a scheduled person shows the date, Restore, and Delete now behind More', async () => {
    net.restoreUserDeletion.mockResolvedValue({ reactivated: true });
    net.runUserDeletionNow.mockResolvedValue({});
    showUsers([user({ suspendedAt: '2026-12-25T10:00:00.000Z', deletion: scheduled })]);
    expect(await screen.findByText('Deleting 24 Jan 2027')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reactivate' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    let dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(net.restoreUserDeletion).toHaveBeenCalledWith('d1'));

    await chooseMore('More actions for Bilal', 'Delete now');
    dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('instead of on 24 Jan 2027');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete now' }));
    await waitFor(() => expect(net.runUserDeletionNow).toHaveBeenCalledWith('d1'));
  });
});

describe('Deleted accounts — scheduled for deletion', () => {
  it('lists companies and people waiting, with Restore; a failed one shows why and Try again', async () => {
    net.listScheduledDeletions.mockResolvedValue({
      companies: [
        {
          id: 'cd1',
          companyId: 'c1',
          companyName: 'Lahore Mart',
          ownerName: 'Bilal',
          ownerEmail: 'bilal@example.com',
          status: 'scheduled',
          purgeAfter: '2027-01-24T10:00:00.000Z',
          reason: 'Owner asked to close',
          isDemo: false,
          allowNewTrial: false,
          requestedAt: '2026-12-25T10:00:00.000Z',
          requestedBy: 'a1',
          requestedByLabel: 'admin@finmatrix.pk',
          error: null,
        },
      ],
      users: [
        {
          id: 'ud1',
          userId: 'u2',
          email: 'sana@example.com',
          username: null,
          displayName: 'Sana',
          status: 'failed',
          purgeAfter: '2026-12-25T10:00:00.000Z',
          reason: 'Left',
          allowNewTrial: false,
          requestedAt: '2026-11-25T10:00:00.000Z',
          requestedBy: 'a1',
          requestedByLabel: null,
          error: 'Not deleted: this person now owns QA Co.',
        },
      ],
    });
    net.restoreCompanyDeletion.mockResolvedValue({ reactivated: true });
    net.runUserDeletionNow.mockResolvedValue({});
    wrap(<DeletedAccountsPage />);
    expect(await screen.findByText('Lahore Mart')).toBeInTheDocument();
    expect(screen.getByText('Deleting 24 Jan 2027')).toBeInTheDocument();
    expect(screen.getByText('Deletion failed')).toBeInTheDocument();
    expect(screen.getByText('Not deleted: this person now owns QA Co.')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Restore' })[0]);
    let dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(net.restoreCompanyDeletion).toHaveBeenCalledWith('cd1'));

    await chooseMore('More actions for Sana', 'Try again');
    dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(net.runUserDeletionNow).toHaveBeenCalledWith('ud1'));
  });
});

describe("The company page's deletion notice", () => {
  function Notice({ deletion }: { deletion: typeof scheduled | null }) {
    const actions = useDeletionActions();
    return (
      <>
        <CompanyDeletionNotice company={{ id: 'c1', name: 'Lahore Mart', deletion }} onRequest={actions.request} />
        {actions.dialogs}
      </>
    );
  }

  it('says when and why, with Restore', async () => {
    net.restoreCompanyDeletion.mockResolvedValue({ reactivated: false });
    wrap(<Notice deletion={scheduled} />);
    const notice = screen.getByTestId('deletion-notice');
    expect(notice).toHaveTextContent('Scheduled for deletion');
    expect(notice).toHaveTextContent('deleted on 24 Jan 2027');
    expect(notice).toHaveTextContent('Reason: Left the company');
    fireEvent.click(within(notice).getByRole('button', { name: 'Restore' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(net.restoreCompanyDeletion).toHaveBeenCalledWith('d1'));
    // Suspended before the deletion: restored, but still suspended — and said so.
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Company restored', {
        description: 'Lahore Mart stays suspended: it was suspended before the deletion.',
      }),
    );
  });

  it('shows nothing when no deletion holds the company', () => {
    wrap(<Notice deletion={null} />);
    expect(screen.queryByTestId('deletion-notice')).not.toBeInTheDocument();
  });
});
