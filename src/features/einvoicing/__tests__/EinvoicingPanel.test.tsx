// @vitest-environment jsdom
// The company page's e-invoicing panel: hidden on an older server, the switch
// with its country, what support sees, and the retry.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({
  getEinvSummary: vi.fn(),
  listEinvDocuments: vi.fn(),
  retryEinvDocument: vi.fn(),
  updateFeatureOverride: vi.fn(),
}));
vi.mock('@/networks/superAdmin/einvoicingAdminNetwork', () => net);
vi.mock('@/networks/superAdmin/platformNetwork', () => ({ updateFeatureOverride: net.updateFeatureOverride }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from 'sonner';

import type { EinvDocumentRow, EinvSummary } from '@/models/einvoicing';
import type { CompanyDetail } from '@/models/platform';

import { EinvoicingPanel } from '../EinvoicingPanel';

const company = (over: Partial<CompanyDetail> = {}): CompanyDetail =>
  ({ id: 'c1', name: 'Lahore Mart', country: null, einvoicingEnabled: false, homeCurrency: 'PKR', ...over }) as CompanyDetail;

const summary = (over: Partial<EinvSummary> = {}): EinvSummary => ({
  company: {
    id: 'c1', name: 'Lahore Mart', country: 'PK', einvoicingEnabled: true, effective: true,
    requiresApproval: false, profileConnected: true, homeCurrency: 'PKR',
  },
  availableCountries: ['PK', 'SA'],
  statuses: { accepted: 12, not_accepted: 1 },
  statusTexts: {},
  waiting: { count: 0, oldestSince: null },
  notInBooks: 0,
  fbrConnection: { status: 'live', configured: true, environment: 'production', scenariosPassed: [], updatedAt: null },
  devices: [],
  recentEvents: [],
  ...over,
});

const row = (over: Partial<EinvDocumentRow> = {}): EinvDocumentRow => ({
  docType: 'invoice', id: 'i1', number: 'INV-2026-0007', date: '2026-12-13', customerName: 'Bismillah Mart',
  total: '1180.00', currency: 'PKR', einvStatus: 'paused', statusText: 'paused: check the connection',
  einvStatusAt: null, fbrInvoiceNumber: null, posted: false, messages: [], ...over,
});

const show = (c: CompanyDetail) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EinvoicingPanel company={c} />
    </QueryClientProvider>,
  );

/** Enabled once the server has said which countries it offers. */
const openSetUp = async () => {
  const button = screen.getByRole('button', { name: 'Set up' });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

beforeEach(() => {
  Object.values(net).forEach((f) => f.mockReset());
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  net.getEinvSummary.mockResolvedValue(summary());
  net.listEinvDocuments.mockResolvedValue({ rows: [], total: 0, pages: 1 });
});

describe('EinvoicingPanel', () => {
  it('shows nothing on a server without e-invoicing', () => {
    const { container } = show(company({ einvoicingEnabled: undefined }));
    expect(container).toBeEmptyDOMElement();
    expect(net.getEinvSummary).not.toHaveBeenCalled();
  });

  it('refuses a country the company does not keep its books in', async () => {
    net.getEinvSummary.mockResolvedValue(summary({ availableCountries: ['SA'], statuses: {}, fbrConnection: null }));
    show(company());
    await openSetUp();
    expect(await screen.findByText(/keeps its books in PKR; Saudi Arabia needs SAR/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('switches it on with the country, sending only those two', async () => {
    net.getEinvSummary.mockResolvedValue(summary({ availableCountries: ['PK'], statuses: {}, fbrConnection: null }));
    net.updateFeatureOverride.mockResolvedValue({});
    show(company());
    await openSetUp();
    expect(await screen.findByText('Send invoices to FBR')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(net.updateFeatureOverride).toHaveBeenCalledWith('c1', { einvCountry: 'PK', eInvoicingEnabled: true }),
    );
  });

  it('shows what waits and why, and retries it', async () => {
    net.getEinvSummary.mockResolvedValue(
      summary({ waiting: { count: 1, oldestSince: new Date(Date.now() - 3 * 3_600_000).toISOString() }, fbrConnection: { status: 'paused', configured: true } }),
    );
    net.listEinvDocuments.mockResolvedValue({
      rows: [row({ messages: [{ code: '0401', message: 'FBR refused the token.' }] }), row({ id: 'i2', einvStatus: 'uncertain', statusText: 'result unknown: check IRIS' })],
      total: 2,
      pages: 1,
    });
    net.retryEinvDocument.mockResolvedValue({ einvStatus: 'accepted', statusText: 'accepted by FBR', posted: true });
    show(company({ country: 'PK', einvoicingEnabled: true }));
    expect(await screen.findByText('Oldest has waited 3 h')).toBeInTheDocument();
    expect(screen.getByText(/FBR refused the token, so sending stopped/)).toBeInTheDocument();
    expect(await screen.findByText(/^FBR refused the token\.$/)).toBeInTheDocument();
    // One retry: the uncertain one is the company's to resolve in IRIS.
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    expect(screen.getByText(/Only the company can resolve this/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(net.retryEinvDocument).toHaveBeenCalledWith('c1', 'invoice', 'i1'));
  });

  it('does not call it done when the books still refuse it', async () => {
    net.listEinvDocuments.mockResolvedValue({
      rows: [row({ einvStatus: 'accepted', statusText: 'accepted by FBR' })], total: 1, pages: 1,
    });
    net.retryEinvDocument.mockResolvedValue({
      einvStatus: 'accepted', statusText: 'accepted by FBR', posted: false,
      messages: [{ message: 'Cannot move 3 x Oil: only 0 on hand.' }],
    });
    show(company({ country: 'PK', einvoicingEnabled: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Post to the books' }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Invoice INV-2026-0007 is still not in the books', {
        description: 'Cannot move 3 x Oil: only 0 on hand.',
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});
