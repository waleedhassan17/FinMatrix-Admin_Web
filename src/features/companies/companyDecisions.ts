// ═══════════════════════════════════════════════════════
// FinMatrix Admin — What can be done to a company
// ═══════════════════════════════════════════════════════
// Shared by the list, the detail page and the dashboard, so an action means
// the same thing — and sends the same status — wherever it is taken.

import { companyStage, deletionHoldsAccount, type DeletionSummary } from '@/models/platform';

/**
 * Each action and its toast. Since launch: approving needs a plan and an end
 * date (or a trial); suspending needs a reason (every session ends at once,
 * and the owner is emailed it); activating reactivates a suspended company
 * exactly as it was, or puts one whose plan ended back on a plan.
 *
 * One vocabulary for companies and people: Suspend and Reactivate. A company
 * that is not suspended but whose plan ended gets "Activate plan".
 */
export const DECISIONS = {
  approve: { status: 'active', toast: 'Company approved' },
  reject: { status: 'rejected', toast: 'Company rejected' },
  deactivate: { status: 'inactive', toast: 'Company suspended' },
  activate: { status: 'active', toast: 'Company reactivated' },
} as const;

export type CompanyAction = keyof typeof DECISIONS;

/** The minimum a decision needs to know about its company. */
export interface DecidableCompany {
  id: string;
  name: string;
  status: string;
  /** Set while FinMatrix has the company suspended. */
  suspendedAt?: string | null;
  /** The plan the owner asked for, pre-selected when approving. */
  requestedPlan?: string | null;
  /** A deletion waiting or running: Restore replaces Reactivate. */
  deletion?: DeletionSummary | null;
}

/**
 * The actions a company's current state allows, primary first.
 *
 * Every state has a way out: awaiting approval → approve or reject; active →
 * suspend; suspended or lapsed → reactivate / activate plan; rejected →
 * approve (a rejection can be reconsidered without the owner registering
 * again). A company being deleted has none here: its notice offers Restore.
 */
export const actionsFor = (company: string | Pick<DecidableCompany, 'status' | 'deletion'>): CompanyAction[] => {
  const status = typeof company === 'string' ? company : company.status;
  if (typeof company !== 'string' && deletionHoldsAccount(company.deletion)) return [];
  switch (companyStage(status)) {
    case 'pending':
      return ['approve', 'reject'];
    case 'active':
      return ['deactivate'];
    case 'inactive':
      return ['activate'];
    case 'rejected':
      return ['approve'];
  }
};

export const ACTION_LABEL: Record<CompanyAction, string> = {
  approve: 'Approve',
  reject: 'Reject',
  deactivate: 'Suspend',
  activate: 'Reactivate',
};

/** The button word for this company: a lapsed plan is activated, not reactivated. */
export const actionLabel = (action: CompanyAction, company?: Pick<DecidableCompany, 'suspendedAt'>): string =>
  action === 'activate' && company && !company.suspendedAt ? 'Activate plan' : ACTION_LABEL[action];

/** The toast after it: "Plan activated" for a lapsed company. */
export const actionToast = (action: CompanyAction, company?: Pick<DecidableCompany, 'suspendedAt'>): string =>
  action === 'activate' && company && !company.suspendedAt ? 'Plan activated' : DECISIONS[action].toast;
