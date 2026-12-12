// @vitest-environment jsdom
// The Activity page and the company's active-time card.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({ getActiveTimeOverview: vi.fn(), getCompanyActiveTime: vi.fn() }));
vi.mock('@/networks/superAdmin/activeTimeNetwork', () => net);

import { CompanyActiveTimePanel } from '@/features/activeTime/CompanyActiveTimePanel';
import { ActivityPage } from '@/pages/activity/ActivityPage';

const wrap = (ui: ReactElement, route = '/activity') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const span = { days: 7, from: days[0], to: days[6], recordingSince: '2026-11-01' };

beforeEach(() => {
  net.getActiveTimeOverview.mockReset().mockResolvedValue({
    ...span,
    totals: { minutes: 125, companies: 1, people: 2, measured: 2 },
    series: days.map((day, i) => ({ day, minutes: i === 5 ? 125 : 0, people: i === 5 ? 2 : 0 })),
    items: [
      {
        companyId: 'c1', companyName: 'Lahore Mart', ownerName: 'Bilal', registeredDay: '2026-11-20', trialEndsAt: '2026-12-20T00:00:00Z',
        members: 5, activePeople: 2, minutes: 125, activeDays: 1, lastActiveDay: '2026-12-12', series: [0, 0, 0, 0, 0, 125, 0],
      },
      {
        companyId: 'c2', companyName: 'Quiet Traders', ownerName: null, registeredDay: '2026-12-11', trialEndsAt: null,
        members: 1, activePeople: 0, minutes: 0, activeDays: 0, lastActiveDay: null, series: [0, 0, 0, 0, 0, 0, 0],
      },
    ],
    pagination: { page: 1, limit: 20, total: 2, pages: 1 },
  });
  net.getCompanyActiveTime.mockReset().mockResolvedValue({
    ...span,
    minutes: 125, activeDays: 1, activePeople: 2, registeredDay: '2026-11-20',
    series: days.map((day, i) => ({ day, minutes: i === 5 ? 125 : 0, people: i === 5 ? 2 : 0 })),
    people: [
      { userId: 'u1', name: 'Bilal', role: 'admin', isOwner: true, minutes: 95, activeDays: 1, lastActiveDay: '2026-12-12', series: [0, 0, 0, 0, 0, 95, 0] },
      { userId: 'u2', name: 'Sana', role: null, isOwner: false, minutes: 30, activeDays: 1, lastActiveDay: '2026-12-12', series: [0, 0, 0, 0, 0, 30, 0] },
    ],
  });
});

describe('Activity page', () => {
  it('says how much each company uses FinMatrix, and which do not', async () => {
    wrap(<ActivityPage />, '/activity?days=7');
    const busy = (await screen.findByText('Lahore Mart')).closest('tr')!;
    expect(within(busy).getByText('2h 5m')).toBeTruthy();
    expect(within(busy).getByText('1 of 7')).toBeTruthy();
    expect(within(busy).getByText('2 of 5')).toBeTruthy();
    expect(within(busy).getByText('Yesterday')).toBeTruthy();
    expect(within(busy).getByText(/Trial ends 20 Dec 2026/)).toBeTruthy();
    const quiet = screen.getByText('Quiet Traders').closest('tr')!;
    expect(within(quiet).getByText('No activity yet')).toBeTruthy();
    // Registered three days ago: three days it could have come, not seven.
    expect(within(quiet).getByText('0 of 3')).toBeTruthy();
  });

  it('the period and the order are asked of the server', async () => {
    wrap(<ActivityPage />);
    await screen.findByText('Lahore Mart');
    expect(net.getActiveTimeOverview).toHaveBeenLastCalledWith(expect.objectContaining({ days: 30, sort: 'most' }));
    fireEvent.click(screen.getByRole('button', { name: '90 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Least active' }));
    await waitFor(() =>
      expect(net.getActiveTimeOverview).toHaveBeenLastCalledWith(expect.objectContaining({ days: 90, sort: 'least' })),
    );
  });

  it('a failed load is an error with a retry, never "no companies"', async () => {
    net.getActiveTimeOverview.mockRejectedValue(new Error('boom'));
    wrap(<ActivityPage />);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeTruthy();
    expect(screen.queryByText('No approved companies yet.')).toBeNull();
  });
});

describe('Company active time', () => {
  it("picking a person shows their graph, and again shows everyone's", async () => {
    wrap(<CompanyActiveTimePanel companyId="c1" />);
    expect(await screen.findByRole('img', { name: /^Everyone: active time/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Bilal/ }));
    expect(screen.getByRole('img', { name: /^Bilal: active time/ })).toBeTruthy();
    expect(screen.getByText(/1h 35m on 1 of 7 days/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show everyone' }));
    expect(screen.getByRole('img', { name: /^Everyone: active time/ })).toBeTruthy();
  });

  it('someone who left is named as such', async () => {
    wrap(<CompanyActiveTimePanel companyId="c1" />);
    expect(await screen.findByText('No longer in the team')).toBeTruthy();
  });
});
