// ═══════════════════════════════════════════════════════
// FinMatrix Admin — applications for full access, business labels, holding a trial
// ═══════════════════════════════════════════════════════
//   GET   /admin/applications?status=&label=&search=&page=   the list
//   GET   /admin/applications/counts                         badge + tabs
//   GET   /admin/applications/:id                            one application
//   GET   /admin/companies/:id/applications                  a company's
//   PATCH /admin/companies/label { companyIds, label }       real / tester / not reviewed
//   POST  /admin/trials/:submissionId/hold { reason? }       stop a trial starting by itself
//
// An application is decided through the decision it names (`decision`):
// a sign-up through approveCompany / rejectCompany, an activation through
// approveSubmission / rejectSubmission (launchAdminNetwork).

import { api, toApiError, unwrapEnvelope } from '@/networks/network/apiHelpers';
import type { Pagination } from '@/networks/superAdmin/launchAdminNetwork';
import type { CompanyLabel } from '@/models/companyLabel';

const call = async <T>(p: Promise<{ data: unknown }>): Promise<T> => {
  try {
    return unwrapEnvelope<T>((await p).data);
  } catch (e) {
    throw toApiError(e);
  }
};

export type ApplicationStatus = 'submitted' | 'approved' | 'rejected';
export type ApplicationPath = 'signup' | 'activation';
/** customers (default) leaves testers out; all includes them. */
export type ApplicationLabelFilter = 'customers' | 'real' | 'unreviewed' | 'tester' | 'all';

export interface ApplicationRow {
  id: string;
  companyId: string;
  companyName: string;
  businessName: string | null;
  accountLabel: CompanyLabel;
  accountLabelText: string;
  path: ApplicationPath;
  stage: string;
  stageLabel: string;
  status: ApplicationStatus;
  requestedPlan: string | null;
  requestedPlanLabel: string | null;
  detailsGiven: boolean;
  sizeSummary: string | null;
  volumeSummary: string | null;
  contactName: string | null;
  contactPhone: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface ApplicationList {
  status: ApplicationStatus;
  label: ApplicationLabelFilter;
  items: ApplicationRow[];
  pagination: Pagination;
}

export const listApplications = (params: {
  status?: ApplicationStatus;
  label?: ApplicationLabelFilter;
  search?: string;
  page?: number;
  limit?: number;
}) => call<ApplicationList>(api.get('/admin/applications', { params }));

export interface ApplicationCounts {
  /** New applications, testers left out: the badge. */
  submitted: number;
  submittedReal: number;
  submittedUnreviewed: number;
  submittedTesters: number;
  approved: number;
  rejected: number;
}

export const getApplicationCounts = () => call<ApplicationCounts>(api.get('/admin/applications/counts'));

export interface AnswerSection {
  key: 'business' | 'size' | 'volume' | 'contact';
  title: string;
  lines: Array<{ label: string; value: string | null }>;
}

export interface ApplicationDetail {
  application: {
    id: string;
    path: ApplicationPath;
    stage: string;
    stageLabel: string;
    status: ApplicationStatus;
    requestedPlan: string | null;
    requestedPlanLabel: string | null;
    note: string | null;
    detailsGiven: boolean;
    submissionId: string | null;
    contact: {
      name: string | null;
      role: string | null;
      phone: string | null;
      email: string | null;
      time: string | null;
    };
    sections: AnswerSection[];
    createdAt: string;
    updatedAt: string;
    decidedAt: string | null;
    decidedBy: string | null;
    decisionNote: string | null;
  };
  company: {
    id: string;
    name: string;
    industry: string | null;
    companyType: string | null;
    phone: string | null;
    email: string | null;
    taxId: string | null;
    address: { city?: string; country?: string } | null;
    status: string;
    rawStatus: string | null;
    createdAt: string;
    suspended: boolean;
    isDemo: boolean;
    accountLabel: CompanyLabel;
    accountLabelText: string;
    customerVerifiedAt: string | null;
    owner: { id: string | null; name: string | null; email: string | null; phone: string | null; emailVerified: boolean };
  };
  evidence: {
    daysSinceSignup: number;
    trial: { running: boolean; startedAt: string | null; endsAt: string | null; convertedAt: string | null } | null;
    plan: { key: string; label: string; endsAt: string | null } | null;
    lastActiveAt: string | null;
    activeDaysLast30: number;
    activeMinutesLast30: number;
    members: number;
    invoices: number;
    customers: number;
    items: number;
    fromDemo: boolean;
  };
  trialEligibility: { eligible: boolean; reason: string | null; message: string | null } | null;
  /** What approves or rejects it; null once decided. */
  decision: { kind: 'company' | 'submission'; id: string } | null;
  history: Array<{
    id: string;
    path: ApplicationPath;
    stage: string;
    stageLabel: string;
    status: ApplicationStatus;
    requestedPlanLabel: string | null;
    detailsGiven: boolean;
    createdAt: string;
    decidedAt: string | null;
    decisionNote: string | null;
  }>;
}

export const getApplication = (id: string) => call<ApplicationDetail>(api.get(`/admin/applications/${id}`));

export interface CompanyApplication {
  id: string;
  path: ApplicationPath;
  stage: string;
  stageLabel: string;
  status: ApplicationStatus;
  requestedPlanLabel: string | null;
  detailsGiven: boolean;
  sizeSummary: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export const getCompanyApplications = (companyId: string) =>
  call<CompanyApplication[] | { items: CompanyApplication[] }>(api.get(`/admin/companies/${companyId}/applications`)).then(
    (r) => (Array.isArray(r) ? r : (r.items ?? [])),
  );

export interface LabelResult {
  label: CompanyLabel;
  labelText: string;
  updated: number;
  unchanged: number;
  missing: string[];
}

export const setCompanyLabels = (companyIds: string[], label: CompanyLabel) =>
  call<LabelResult>(api.patch('/admin/companies/label', { companyIds, label }));

export const holdTrial = (submissionId: string, reason?: string) =>
  call<{ submissionId: string; companyId: string; held: boolean; holdReason: string | null }>(
    api.post(`/admin/trials/${submissionId}/hold`, reason ? { reason } : {}),
  );
