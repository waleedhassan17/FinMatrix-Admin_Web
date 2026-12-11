# Repo audit: FinMatrix-Admin_Web (super-admin web console, e-invoicing Phase 1)

Branch `feature/einvoicing-pk-ksa` from `origin/main` at `616d7a7` (12 Dec 2026). Backend plans: `FinMatrix-Backend/docs/einv/`.

## Stack

| Area | What is there | Where |
|---|---|---|
| Build | Vite + React 19 + TypeScript, Vitest | `package.json`, `vite.config.ts`, `vitest.config.ts` |
| Routing / data | react-router, react-query, axios network layer | `src/app/router.tsx`, `src/networks/superAdmin/platformNetwork.ts` |
| UI | Own `components/ui`, `layout`, `brand`; same design tokens as the customer web app | `src/components/*`, `src/theme/*` |
| Companies | List, detail, approve/reject/suspend actions, **feature override dialog** (`allFeaturesUnlocked`, `companyType`, `inventoryEnabled`) | `src/pages/companies/CompaniesPage.tsx`, `CompanyDetailPage.tsx`, `FeatureOverrideDialog.tsx`, `src/features/companies/*` |
| Models | Platform company model | `src/models/platform.ts` |
| Env | `VITE_API_URL`, Sentry | `.env.example`, `src/config/connectionStrings.ts` |
| Flags | `src/config/featureFlags.ts` | — |

## E-invoicing additions

- Company detail: an "E-invoicing" switch (separate from the kill switch, D-ENG-02), showing country and readiness (tax profile complete, connection or units active).
- A tenant health tab: queue depth, pending, rejected / not accepted, uncertain, certificate expiry, token status, and the last 20 documents with their status.
- Support retry for a failed document, sending an `Idempotency-Key`.
- Never shows keys, tokens, OTPs or secrets; the backend never returns them.
