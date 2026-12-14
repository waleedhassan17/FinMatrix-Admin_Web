# Draft PR: FinMatrix-Admin_Web: e-invoicing toggle, tenant health and support retry

**Status:** draft, local branch `feature/einvoicing-pk-ksa`, not pushed (owner pushes and opens the PR).

## Linked branches (local, not pushed)

All five repos use the branch `feature/einvoicing-pk-ksa`:
FinMatrix-Backend · FinMatrix-Website (FinMatrix-Web) · FinMatrix (RN app) · FinMatrix-Admin_Web · FinMatrix-Admin-App

Specifications: `FinMatrix-Backend/docs/einv/01–06`. Audit, data model and decisions: `FinMatrix-Backend/docs/einv/{repo-audit,data-model-plan,decisions}.md`.

## Engineering definition of done

- [ ] All Build Plan "Done when" checks for Phases 1–4 (KSA) and Phase 9 (PK) pass
- [ ] Unit, integration (Testcontainers), contract and end-to-end tests green; coverage ≥ 85% on `libs/einv-*`
- [ ] Every KSA golden fixture passes the ZATCA SDK (hash, signature, QR, XSD, Schematron)
- [ ] KSA developer-portal run passes for 1000, 0100 and 1100 units; simulation-ready (owner supplies OTP)
- [ ] FBR sandbox scenarios SN001, SN002, SN005–SN008 pass; no test path can produce two FBR numbers for one sale
- [ ] 200 parallel issues on one EGS unit produce a gap-free, correctly chained sequence
- [ ] RLS, immutability and audit-chain tests pass; secrets never appear in logs (redaction test)
- [ ] Load test at 10× expected peak against mocks; restore drill documented
- [ ] Web, mobile and admin screens match the design canvas flows; accessibility checks pass; Arabic RTL labels reviewed (KSA only: the owner dropped Urdu on 14 Dec 2026, see D-LANG)
- [ ] Feature is off by default and can be enabled per company; existing invoicing for companies without it is unchanged
- [ ] Runbooks written: ZATCA down, certificate expiry, chain gap, FBR down, `UNCERTAIN` invoices
- [ ] `docs/einv/CHANGELOG.md` and updated API docs (OpenAPI) committed
- [ ] Environment and configuration files complete in every repo; app refuses to start on bad config; secret-scan CI check green
- [ ] Approval flow works for invoices and notes; rider sales bypass it
- [ ] Deployment configuration for staging and production reads secrets from the secret manager

## Decisions to confirm

See `FinMatrix-Backend/docs/einv/decisions.md`. Rows marked **Confirm** need the owner or a tax adviser: D-01, D-03, D-04, D-06, D-07, **D-PK1**, **D-PK3**, **D-KSA-DATA**, D-LEDGER, D-ENG-01 (conflicts with Doc 3 §13.1), D-ENG-15, D-APP-01, D-PK-SPELL, D-PK-QR, D-PK-CN.

## Progress notes

### Phase 1 — audit and data-model plan (12 Dec 2026)

- `docs/einv/repo-audit.md` written for this repo.

### Phase 7 — support's view of a company's e-invoicing (13–14 Dec 2026)

On the company detail page (`EinvoicingPanel`, `EinvoicingDialog`):
- the e-invoicing switch with its country (Pakistan or Saudi Arabia). It is off by default, and the "all features unlocked" kill switch never turns it on (D-ENG-02);
- once it is on, what support needs to answer "why is my invoice stuck":
  - what is waiting, and since when;
  - what FBR or ZATCA refused;
  - the FBR connection state or the device certificates;
  - a retry, sent with an Idempotency-Key.
- No keys, tokens, OTPs or secrets are shown or asked for (brief: admin apps have no access to them).
- Text in English; the owner dropped Urdu on 14 Dec 2026 (D-LANG).

**How it was checked:** Vitest: 28 files, 238 tests pass (3 skipped), including `EinvoicingPanel.test.tsx` and `models/__tests__/einvoicing.test.ts`.
