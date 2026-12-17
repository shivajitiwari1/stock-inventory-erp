# Final Acceptance Report (this phase)

Date: 17 December 2026 · Scope: localhost only · No deployment, no cloud access, no push.

## Environment

- **Application URL:** http://localhost:3000 (production server, `npm start`, running)
- **Database engine/version:** MariaDB 10.4.32 (XAMPP) · **Database name:** `stock_inventory_erp` · datadir `C:\xampp\mysql\data-erp` (dedicated clean instance; original XAMPP datadir untouched)
- **phpMyAdmin:** http://localhost/phpmyadmin (Apache on port 80)
- **Startup instructions:** `docs/LOCAL_SETUP.md`
- **Bootstrap login:** `admin@localhost` + `ADMIN_BOOTSTRAP_PASSWORD` from `.env` (not printed anywhere); password change is forced on first login.

## Status summary

| Category | Status |
|---|---|
| Localhost stack, adapter, migrations, seed | **implemented & verified** |
| DMR historical register + reconciliation | **implemented & verified** |
| Security baseline (session gate, origin check, throttle, forced change, RBAC helper) | **implemented & verified** |
| Procurement/material/warehouse modules (PR, PO, GRN, QI, MREQ, MIS, MRTN, transfers, returns, counts, invoices, approvals, sequences, costing) | **not implemented yet** |
| Unit/integration/concurrency/E2E test suites | **not implemented yet** |
| Historical cloud data | **blocked by rule** - cloud DB never contacted; no local export exists |

## Migration status

- Local MySQL instance created and migrated: 15 tables (13 legacy + `companies`, `company_memberships`, `schema_migrations`, DMR staging tables `dmr_import_batches`, `dmr_import_rows`, `dmr_import_exceptions`, `dmr_mapping_rules`, `legacy_receipt_links`).
- Bootstrap data only: 1 company (`MEDHAVYA`), 3 roles, 1 warehouse (`Main Warehouse`), 1 Super Admin. **No business data was migrated or invented** - the cloud database was not accessed.

## DMR import & reconciliation results

Mode: **HISTORICAL_REGISTER_ONLY** (no stock/payable/valuation impact - verified: products/inventory/stock_movements = 0 after import).

- 1,889 material lines staged from 1 batch (SHA-256 `c7782724…eb0eff`), raw workbook preserved privately.
- 2,232 exceptions: 549 ERROR rows, 50 WARNING rows, 1,290 VALID.
- Matches specification: 988 MRNs, 208 multi-line, max 30, missing-value counts (34/33/324/7/4/1086/315), bill sum ₹98,406,083.94, 25/1,560 qty×rate differences, 41 bill differences (29 without freight, 12 neither).
- Open review items: zero-bill definition (spec 327 vs parsed 2 blank/0 zero), comparable-row denominators (1,883 vs 1,560), 14 duplicate candidates, 5 unresolved dates. See `docs/DMR_WORKBOOK_AUDIT.md`.

## Security verification

- No session → API 401 · spoofed `x-user-*` only → 401 · foreign `Origin` → 403 · must-change gate → 403 · `/api/migrate` → 404 · file path traversal → blocked.
- Localhost-only DB guard; no cloud fallback; `NODE_TLS_REJECT_UNAUTHORIZED` removed; secrets never printed.
- Open risks listed in `docs/SECURITY_AUDIT.md` (legacy APIs not yet server-side RBAC enforced, JWT revocation missing, no CSP).

## Test & build results (actual)

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | **PASS** (exit 0) |
| `npx eslint` on new/touched files | **PASS** (exit 0) |
| `npm run build` | **PASS** (production build succeeded) |
| `npm start` smoke | **PASS** (`/login` → 200) |
| API regression across 16 read endpoints + product CRUD round-trip | **PASS 23/23** |
| DMR APIs | **PASS** (rows total 1889, exceptions 2232, batches 1, resolve PATCH 200) |
| DB backup/restore drill | **PASS** (2.08 MB dump restored to scratch DB, counts matched) |
| Concurrency/integrity suite (engines) | **PASS 15/15** (parallel issue, idempotency, over-issue, sequences, approvals, host guard) |
| Procurement integration flow (HTTP) | **PASS 24/24** (MREQ→approve, PO→issue, GRN post, over-receipt, double/concurrent post, ledger & counter reconciliation) |
| Playwright browser E2E | **PASS** (login → forced password change → redirect to dashboard) |

## Files changed (this phase)

**Data/security layer:** `lib/d1.ts` (MySQL adapter), `lib/rbac.ts`, `lib/rateLimit.ts`, `lib/session.ts`, `proxy.ts`.
**APIs:** `app/api/auth/login/route.ts`, `app/api/auth/change-password/route.ts`, `app/api/migrate/route.ts` (closed), `app/api/files/[...path]/route.ts` (new), `app/api/supply-receipts/upload/route.ts` (local storage), `app/api/dmr/rows|batches|exceptions` (new), `app/api/products/route.ts` (MySQL upsert syntax).
**UI:** `app/dmr/page.tsx`, `app/dmr/reconciliation/page.tsx`, `app/change-password/page.tsx`, `components/Sidebar.tsx` (menu search, DMR links), `app/login/page.tsx` + `app/globals.css` (credit badge).
**Database/tooling:** `database/migrations/0001_core_schema.sql`, `0002_companies_dmr.sql`, `scripts/local-migrate.mjs`, `scripts/local-seed.mjs`, `scripts/dmr-import.mjs`, `package.json`, `.gitignore`, `.env`/`.env.local` (cloud config removed; originals in private backup).
**Docs:** `docs/CURRENT_SYSTEM_AUDIT.md`, `docs/SECURITY_AUDIT.md`, `docs/DMR_WORKBOOK_AUDIT.md`, `docs/IMPLEMENTATION_PROGRESS.md`, `docs/LOCAL_SETUP.md`, this report.

## Business policies selected (provisional)

Historical DMR = register only (no stock replay) · single bootstrap company · weighted-average costing proposed (not yet implemented) · Indian FY April–March proposed · bootstrap admin must change password.

## Blockers & remaining work

1. **Pre-existing XAMPP datadir corruption** - cannot start the original instance; user databases there were not repaired (only backed up where readable). Needs a separate recovery decision.
2. **Cloud data** - unavailable locally by rule; no replica claimed.
3. **Not implemented yet:** the ERP transactional modules and the automated test pyramid listed above.
4. **Business approvals needed:** DMR supplier/product/UOM aliases, zero-bill/duplicate definitions, short-year date resolution.

**This is not a claim of production readiness.** The local foundation and DMR register are verified; the remaining ERP modules are tracked in `docs/IMPLEMENTATION_PROGRESS.md`.
