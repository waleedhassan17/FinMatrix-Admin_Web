// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Real businesses
// ═══════════════════════════════════════════════════════
// The companies list fixed to the businesses marked as really using
// FinMatrix, so the people who matter are one click away from the testers
// who signed up during the testing phase. Its own route (not
// /companies?label=real) so the sidebar highlights the right link.

import { CompaniesPage } from './CompaniesPage';

export function RealBusinessesPage() {
  return <CompaniesPage fixedLabel="real" />;
}

export default RealBusinessesPage;
