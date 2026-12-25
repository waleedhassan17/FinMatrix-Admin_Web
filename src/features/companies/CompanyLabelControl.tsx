// ═══════════════════════════════════════════════════════
// FinMatrix Admin — set one company's label
// ═══════════════════════════════════════════════════════
// Real business · Not reviewed · Tester, as one choice. Reversible and audited
// on the server (company_label_set), so it applies on the tap; the toast says
// what changed. A tester may later be deleted in bulk; nothing is deleted here.

import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Chip } from '@/components/ui/Chip';
import { useSettle } from '@/features/platform/invalidation';
import { COMPANY_LABEL_TEXT, COMPANY_LABELS, labelOf, type CompanyLabel } from '@/models/companyLabel';
import { setCompanyLabels } from '@/networks/superAdmin/applicationsNetwork';

const HINT: Record<CompanyLabel, string> = {
  real: 'A business using FinMatrix for real. Shown under Real businesses, never deleted in bulk.',
  unreviewed: 'Nobody has said yet whether this is a real business or a tester.',
  tester: 'From the testing phase. Left out of Applications and the counts, and may be deleted in bulk.',
};

export function CompanyLabelControl({
  company,
  onChanged,
}: {
  company: { id: string; name: string; accountLabel?: string | null; isDemo?: boolean | null };
  onChanged?: (label: CompanyLabel) => void;
}) {
  const { afterLabelChange } = useSettle();
  const current = labelOf(company);
  const set = useMutation({
    mutationFn: (label: CompanyLabel) => setCompanyLabels([company.id], label),
    onSuccess: (r) => {
      toast.success(`Marked as ${r.labelText.toLowerCase()}`, { description: company.name });
      afterLabelChange();
      onChanged?.(r.label);
    },
    onError: (e: Error) => toast.error('Could not change the label', { description: e.message }),
  });
  const shown = set.isPending && set.variables ? set.variables : current;

  return (
    <div className="flex flex-col gap-sm">
      <div className="flex flex-wrap gap-xs" role="group" aria-label="Account label">
        {COMPANY_LABELS.map((l) => (
          <Chip key={l} active={shown === l} onClick={() => !set.isPending && l !== current && set.mutate(l)}>
            {COMPANY_LABEL_TEXT[l]}
          </Chip>
        ))}
      </div>
      <p className="text-body-sm text-text-secondary">{HINT[shown]}</p>
    </div>
  );
}

export default CompanyLabelControl;
