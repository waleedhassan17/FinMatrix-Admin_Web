// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Active time endpoints (read only)
// ═══════════════════════════════════════════════════════

import type {
  ActiveTimeOverview,
  ActiveTimeRange,
  CompanyActiveTime,
} from '@/models/activeTime';
import { api, toApiError, unwrapEnvelope } from '@/networks/network/apiHelpers';

const read = async <T>(path: string, params: Record<string, unknown>): Promise<T> => {
  try {
    const response = await api.get(path, { params });
    return unwrapEnvelope<T>(response.data);
  } catch (e) {
    throw toApiError(e);
  }
};

export const getActiveTimeOverview = (query: {
  days: ActiveTimeRange;
  search?: string;
  sort: 'most' | 'least';
  page: number;
  limit: number;
}) => read<ActiveTimeOverview>('/super-admin/active-time', query);

export const getCompanyActiveTime = (companyId: string, days: ActiveTimeRange) =>
  read<CompanyActiveTime>(`/super-admin/companies/${companyId}/active-time`, { days });
