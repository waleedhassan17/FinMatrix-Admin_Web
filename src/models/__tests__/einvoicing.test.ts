import { describe, expect, it } from 'vitest';

import { canRetry, certificateState, documentName, einvCounts, waitedFor, type EinvSummary } from '../einvoicing';

const NOW = new Date('2026-12-13T12:00:00Z').getTime();

describe('canRetry', () => {
  it('offers a retry only where the server can act', () => {
    expect(canRetry({ einvStatus: 'pending', posted: false })).toBe(true);
    expect(canRetry({ einvStatus: 'issuing', posted: false })).toBe(true);
    expect(canRetry({ einvStatus: 'paused', posted: false })).toBe(true);
    // Valid with FBR, missing from the books.
    expect(canRetry({ einvStatus: 'accepted', posted: false })).toBe(true);
    expect(canRetry({ einvStatus: 'accepted', posted: true })).toBe(false);
  });

  it('never offers one for a result only the company can check in IRIS', () => {
    expect(canRetry({ einvStatus: 'uncertain', posted: false })).toBe(false);
    expect(canRetry({ einvStatus: 'not_accepted', posted: false })).toBe(false);
    expect(canRetry({ einvStatus: 'draft', posted: false })).toBe(false);
  });
});

describe('certificateState', () => {
  it('warns from 30 days and says when it has expired', () => {
    expect(certificateState('2027-06-01T00:00:00Z', NOW)?.tone).toBe('ok');
    expect(certificateState('2026-12-20T12:00:00Z', NOW)).toEqual({ tone: 'soon', daysLeft: 7 });
    expect(certificateState('2026-12-13T11:00:00Z', NOW)?.tone).toBe('expired');
    expect(certificateState(null, NOW)).toBeNull();
    expect(certificateState('rubbish', NOW)).toBeNull();
  });
});

describe('waitedFor', () => {
  it('reads in minutes, hours, then days', () => {
    expect(waitedFor('2026-12-13T11:40:00Z', NOW)).toBe('20 min');
    expect(waitedFor('2026-12-13T09:00:00Z', NOW)).toBe('3 h');
    expect(waitedFor('2026-12-10T12:00:00Z', NOW)).toBe('3 days');
    expect(waitedFor(null, NOW)).toBeNull();
  });
});

it('counts valid and broken e-invoices, and names an unnumbered draft', () => {
  const s = { statuses: { accepted: 5, cleared_warn: 2, not_accepted: 1, uncertain: 1, draft: 4 } } as unknown as EinvSummary;
  expect(einvCounts(s)).toEqual({ valid: 7, needsFix: 2, total: 13 });
  expect(documentName({ docType: 'credit_memo', number: null })).toBe('Credit note (no number yet)');
  expect(documentName({ docType: 'invoice', number: 'INV-1' })).toBe('Invoice INV-1');
});
