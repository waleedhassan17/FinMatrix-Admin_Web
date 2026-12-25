import { StatusBadge } from '@/components/ui/StatusBadge';
import { COMPANY_LABEL_BADGE, COMPANY_LABEL_TEXT, labelOf } from '@/models/companyLabel';

/** Real business · Not reviewed · Tester — one badge, the same everywhere. */
export function CompanyLabelBadge({
  row,
  hideUnreviewed = false,
}: {
  row: { accountLabel?: string | null; isDemo?: boolean | null };
  /** In long lists, "Not reviewed" on every row is noise. */
  hideUnreviewed?: boolean;
}) {
  const label = labelOf(row);
  if (hideUnreviewed && label === 'unreviewed') return null;
  return <StatusBadge status={COMPANY_LABEL_BADGE[label]} label={COMPANY_LABEL_TEXT[label]} />;
}

export default CompanyLabelBadge;
