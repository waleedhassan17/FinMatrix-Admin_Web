// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Switch e-invoicing on or off for a company
// ═══════════════════════════════════════════════════════
// The same PATCH /super-admin/companies/:id/feature-override the feature
// dialog uses, in a dialog of its own: this one changes how the company's
// invoices legally work, so it names the authority and says what changes.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Select } from '@/components/ui/Select';
import { useSettle } from '@/features/platform/invalidation';
import { EINV_COUNTRIES, type EinvCountry } from '@/models/einvoicing';
import type { CompanyDetail, FeatureOverrideInput } from '@/models/platform';
import { updateFeatureOverride } from '@/networks/superAdmin/platformNetwork';

export function EinvoicingDialog({
  company,
  open,
  onOpenChange,
  availableCountries,
  countryLocked,
}: {
  company: CompanyDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availableCountries: readonly EinvCountry[];
  /** The company has issued e-invoices: the country is part of each of them. */
  countryLocked: boolean;
}) {
  const { afterFeatureOverride } = useSettle();
  const queryClient = useQueryClient();
  const wasOn = !!company.einvoicingEnabled;
  const [country, setCountry] = useState<EinvCountry | ''>(
    company.country ?? (availableCountries.length === 1 ? availableCountries[0] : ''),
  );
  const [on, setOn] = useState(wasOn || !company.country);

  const books = company.homeCurrency ?? 'PKR';
  const wrongCurrency = !!country && country !== company.country && EINV_COUNTRIES[country].currency !== books;
  const authority = country ? EINV_COUNTRIES[country].authority : 'the tax authority';

  const save = useMutation({
    mutationFn: () => {
      // Only what changed is sent (see FeatureOverrideDialog).
      const input: FeatureOverrideInput = {};
      if (country && country !== company.country) input.einvCountry = country;
      if (on !== wasOn) input.eInvoicingEnabled = on;
      return updateFeatureOverride(company.id, input);
    },
    onSuccess: () => {
      afterFeatureOverride(company.id);
      void queryClient.invalidateQueries({ queryKey: ['companies', 'detail', company.id, 'einvoicing'] });
      toast.success(on ? `E-invoicing is on (${authority})` : 'E-invoicing is off', { description: company.name });
      onOpenChange(false);
    },
    onError: (e: Error) => toast.error('Could not change e-invoicing', { description: e.message }),
  });

  const changed = (!!country && country !== company.country) || on !== wasOn;

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="E-invoicing"
      description={`${company.name} sends its invoices to FBR or ZATCA when this is on.`}
      confirmLabel="Save"
      destructive={wasOn && !on}
      busy={save.isPending}
      confirmDisabled={!changed || !country || wrongCurrency}
      onConfirm={() => save.mutate()}
    >
      <div className="flex flex-col gap-md">
        <Select<EinvCountry>
          label="Country"
          value={country}
          onChange={setCountry}
          disabled={countryLocked}
          options={availableCountries.map((c) => ({
            value: c,
            label: `${EINV_COUNTRIES[c].label} · ${EINV_COUNTRIES[c].authority}`,
          }))}
          placeholder="Choose the country"
          hint={
            countryLocked
              ? 'Fixed: this company has issued e-invoices.'
              : 'Cannot be changed after the first e-invoice.'
          }
          error={
            wrongCurrency && country
              ? `This company keeps its books in ${books}; ${EINV_COUNTRIES[country].label} needs ${EINV_COUNTRIES[country].currency}. The owner sets the currency in Settings before the first entry.`
              : undefined
          }
        />

        <label className="flex items-start gap-sm">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => setOn(e.target.checked)}
            className="mt-[3px] size-4 shrink-0"
          />
          <span className="flex flex-col">
            <span className="text-label-md text-text-primary">Send invoices to {authority}</span>
            <span className="text-body-sm text-text-secondary">
              {on
                ? `New invoices are drafts until ${authority} accepts them. Invoices already made are unchanged. The owner still completes Settings › E-invoicing before the first one is sent.`
                : 'New invoices are ordinary invoices. E-invoices already issued stay as they are and cannot be edited.'}
            </span>
          </span>
        </label>
      </div>
    </ConfirmDialog>
  );
}

export default EinvoicingDialog;
