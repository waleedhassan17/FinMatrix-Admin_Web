// ═══════════════════════════════════════════════════════
// FinMatrix Admin — E-invoicing support (/admin/einvoicing/*)
// ═══════════════════════════════════════════════════════

import { api, idempotent, toApiError, unwrapEnvelope } from '@/networks/network/apiHelpers';
import type { EinvDocumentRow, EinvSummary } from '@/models/einvoicing';

export interface EinvDocumentPage {
  rows: EinvDocumentRow[];
  total: number;
  pages: number;
}

export interface EinvRetryOutcome {
  einvStatus: string;
  statusText: string;
  posted: boolean;
  messages?: { code?: string | null; message: string }[];
}

export const getEinvSummary = async (companyId: string): Promise<EinvSummary> => {
  try {
    const response = await api.get(`/admin/einvoicing/companies/${companyId}/summary`);
    return unwrapEnvelope<EinvSummary>(response.data);
  } catch (e) {
    throw toApiError(e);
  }
};

/**
 * One page of the company's e-invoices. The pagination sits BESIDE `data`
 * (common/utils/paged-response.util.ts), not inside it.
 */
export const listEinvDocuments = async (
  companyId: string,
  params: { issues?: boolean; status?: string[]; page?: number; limit?: number },
): Promise<EinvDocumentPage> => {
  try {
    const response = await api.get(`/admin/einvoicing/companies/${companyId}/documents`, {
      params: {
        ...(params.issues ? { issues: 'true' } : {}),
        ...(params.status?.length ? { status: params.status.join(',') } : {}),
        page: params.page ?? 1,
        limit: params.limit ?? 10,
      },
    });
    const body = response.data as { pagination?: { total?: number; totalPages?: number } };
    const rows = unwrapEnvelope<EinvDocumentRow[]>(response.data) ?? [];
    return {
      rows,
      total: body.pagination?.total ?? rows.length,
      pages: body.pagination?.totalPages ?? 1,
    };
  } catch (e) {
    throw toApiError(e);
  }
};

/**
 * Check a waiting document again, or post a valid one that missed the books.
 * The server sends identical content and needs an Idempotency-Key, so a
 * double click can never issue twice.
 */
export const retryEinvDocument = async (
  companyId: string,
  docType: string,
  id: string,
): Promise<EinvRetryOutcome> => {
  try {
    const response = await api.post(
      `/admin/einvoicing/companies/${companyId}/documents/${docType}/${id}/retry`,
      {},
      idempotent(),
    );
    return unwrapEnvelope(response.data);
  } catch (e) {
    throw toApiError(e);
  }
};
