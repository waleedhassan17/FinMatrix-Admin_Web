// ═══════════════════════════════════════════════════════
// FinMatrix Admin — what we know about an account
// ═══════════════════════════════════════════════════════
// Real business, tester (from the testing phase; may be bulk-deleted), or not
// reviewed yet. The server derives it from is_demo and customer_verified_at
// and is its only writer; this file only words and colours it.

export type CompanyLabel = 'real' | 'tester' | 'unreviewed';

export const COMPANY_LABELS: readonly CompanyLabel[] = ['real', 'unreviewed', 'tester'];

export const COMPANY_LABEL_TEXT: Record<CompanyLabel, string> = {
  real: 'Real business',
  tester: 'Tester',
  unreviewed: 'Not reviewed',
};

/** The StatusBadge tier each label reads as: green, calm blue, grey. */
export const COMPANY_LABEL_BADGE: Record<CompanyLabel, string> = {
  real: 'active',
  unreviewed: 'open',
  tester: 'draft',
};

export const isCompanyLabel = (v: unknown): v is CompanyLabel =>
  typeof v === 'string' && (COMPANY_LABELS as readonly string[]).includes(v);

/**
 * A row's label. Rows from a server that predates labels carry only isDemo:
 * a demo is a tester, anything else is not reviewed.
 */
export const labelOf = (row: { accountLabel?: string | null; isDemo?: boolean | null }): CompanyLabel =>
  isCompanyLabel(row.accountLabel) ? row.accountLabel : row.isDemo ? 'tester' : 'unreviewed';

/** What a bulk "mark as" says before it runs. */
export function labelConfirmText(label: CompanyLabel, count: number): { title: string; description: string } {
  const n = `${count} ${count === 1 ? 'company' : 'companies'}`;
  switch (label) {
    case 'real':
      return {
        title: `Mark ${n} as real ${count === 1 ? 'business' : 'businesses'}?`,
        description:
          'They show under Real businesses and in the Applications list. Real businesses can never be deleted in bulk.',
      };
    case 'tester':
      return {
        title: `Mark ${n} as ${count === 1 ? 'a tester' : 'testers'}?`,
        description:
          'Testers are left out of Applications and the dashboard counts, and they can be deleted in bulk. Nothing is deleted now.',
      };
    default:
      return {
        title: `Clear the label on ${n}?`,
        description: 'They go back to Not reviewed.',
      };
  }
}
