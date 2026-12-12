// ═══════════════════════════════════════════════════════
// FinMatrix Admin — E-invoicing (FBR Digital Invoicing / ZATCA)
// ═══════════════════════════════════════════════════════
// GET /admin/einvoicing/companies/:id/summary and /documents: one company's
// e-invoicing health for support. Statuses, counts and certificate dates only.
// No key, token, one-time password or secret is in these responses, and
// nothing here should ever ask for one.

export type EinvCountry = 'PK' | 'SA';

export const EINV_COUNTRIES: Record<EinvCountry, { label: string; authority: string; currency: string }> = {
  PK: { label: 'Pakistan', authority: 'FBR', currency: 'PKR' },
  SA: { label: 'Saudi Arabia', authority: 'ZATCA', currency: 'SAR' },
};

/** Statuses that count as a valid e-invoice. */
const VALID = ['cleared', 'cleared_warn', 'reported', 'reported_warn', 'accepted'];
/** On its way: FinMatrix retries these by itself. */
export const WAITING_STATUSES = ['issuing', 'pending', 'paused'];
const NEEDS_FIX = ['rejected', 'invalid', 'not_accepted', 'uncertain'];

export interface EinvDevice {
  id: string;
  name: string;
  kind: string;
  invoiceTypes: string | null;
  status: string;
  environment: string | null;
  certNotAfter: string | null;
  lastSeenAt: string | null;
}

export interface FbrConnection {
  /** `unavailable`: the e-invoicing service did not answer. */
  status: 'setup' | 'testing' | 'live' | 'paused' | 'unavailable';
  configured?: boolean;
  environment?: 'sandbox' | 'production' | null;
  scenariosPassed?: string[];
  updatedAt?: string | null;
}

export interface EinvSummary {
  company: {
    id: string;
    name: string;
    country: EinvCountry | null;
    einvoicingEnabled: boolean;
    /** On AND allowed by the company's plan. */
    effective: boolean;
    requiresApproval: boolean;
    profileConnected: boolean;
    homeCurrency: string;
  };
  availableCountries: EinvCountry[];
  statuses: Record<string, number>;
  statusTexts: Record<string, string>;
  waiting: { count: number; oldestSince: string | null };
  notInBooks: number;
  fbrConnection: FbrConnection | null;
  devices: EinvDevice[];
  recentEvents: { event_id: string; type: string; received_at: string; processed_at: string | null }[];
}

export interface EinvDocumentRow {
  docType: string;
  id: string;
  number: string | null;
  date: string;
  customerName: string | null;
  total: string;
  currency: string | null;
  einvStatus: string;
  statusText: string;
  einvStatusAt: string | null;
  fbrInvoiceNumber: string | null;
  posted: boolean;
  messages: { code?: string | null; message: string }[];
}

const DOC_LABEL: Record<string, string> = {
  invoice: 'Invoice',
  debit_note: 'Debit note',
  credit_memo: 'Credit note',
};

/** "Invoice INV-2026-0007", or "Invoice (no number yet)" for a draft. */
export const documentName = (d: Pick<EinvDocumentRow, 'docType' | 'number'>): string =>
  `${DOC_LABEL[d.docType] ?? 'Document'} ${d.number ?? '(no number yet)'}`;

const sum = (s: EinvSummary, keys: string[]): number =>
  keys.reduce((n, k) => n + (s.statuses[k] ?? 0), 0);

export const einvCounts = (s: EinvSummary): { valid: number; needsFix: number; total: number } => ({
  valid: sum(s, VALID),
  needsFix: sum(s, NEEDS_FIX),
  total: Object.values(s.statuses).reduce((a, b) => a + b, 0),
});

/**
 * Can support do anything about this document?
 *
 * Waiting documents can be checked or sent again (the server sends identical
 * content, so it can never issue twice), and a valid one missing from the
 * books can be posted. An `uncertain` one is the company's to resolve: only
 * they can see IRIS.
 */
export const canRetry = (d: Pick<EinvDocumentRow, 'einvStatus' | 'posted'>): boolean =>
  WAITING_STATUSES.includes(d.einvStatus) || (VALID.includes(d.einvStatus) && !d.posted);

const DAY = 86_400_000;

/** How close a device certificate is to expiring, warned from 30 days. */
export const certificateState = (
  certNotAfter: string | null,
  now: number,
): { tone: 'ok' | 'soon' | 'expired'; daysLeft: number } | null => {
  if (!certNotAfter) return null;
  const left = new Date(certNotAfter).getTime() - now;
  if (Number.isNaN(left)) return null;
  const daysLeft = Math.floor(left / DAY);
  return { tone: left <= 0 ? 'expired' : daysLeft <= 30 ? 'soon' : 'ok', daysLeft };
};

/** "3 h", "2 days" since a moment, for how long something has waited. */
export const waitedFor = (since: string | null, now: number): string | null => {
  if (!since) return null;
  const minutes = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
  if (Number.isNaN(minutes)) return null;
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
};
