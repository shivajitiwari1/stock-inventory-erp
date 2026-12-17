# Implementation Progress

Updated: 17 December 2026 · Legend: **✅ implemented & tested** · 🟡 in progress · ⬜ not started · ⛔ blocked

## Phase A - Audit, environment, local DB/storage migration, backup

| Item | Status | Evidence |
|---|---|---|
| Baseline audit | ✅ | `docs/CURRENT_SYSTEM_AUDIT.md` (33 tables in `stock_inventory_erp`, migrations 0001-0005 applied) |
| Git checkpoint + project backup | ✅ | refs `phase-a-20261217-150408`, `phase-b-20261217-171553`; DB dump `backups/db-b-20261217-171553.sql` |
| Local MariaDB instance | ✅ | MariaDB 10.4.32, DB `stock_inventory_erp`, separate datadir `C:\xampp\mysql\data-erp`, loopback-only |
| MySQL adapter (pool, transactions, deadlock retry, localhost guard) | ✅ | `lib/d1.ts`; `tsc` pass; API regression 23/23 |
| Versioned migrations with checksums + lock | ✅ | `database/migrations/0001..0005`, `scripts/local-migrate.mjs` (runs as `erp_migrator`) |
| Bootstrap seed (company, roles, warehouse, Super Admin, must-change flag) | ✅ | `scripts/local-seed.mjs` |
| Forced first-login password change | ✅ | `/change-password` page; `/api/dashboard` returns 403 until changed |
| Private local file storage + authorized download | ✅ | `storage/` (gitignored) + `/api/files/[...path]` (traversal blocked) |
| Remove cloud runtime config | ✅ | Neon URL, Cloudflare tokens, Vercel blob/oidc tokens and `NODE_TLS_REJECT_UNAUTHORIZED` removed from `.env*`; originals preserved only in private backup |
| Backup + restore drill | ✅ | `backups/db-*.sql` restored into scratch DB; counts matched; scratch DB dropped |
| Database security | ✅ | root password protected; least-privilege `erp_app` (DDL/GRANT denied - verified), `erp_migrator`, `erp_backup`; phpMyAdmin config synced |
| Loopback-only exposure | ✅ | MariaDB 127.0.0.1:3306, Apache `Listen 127.0.0.1:80`, Next `-H 127.0.0.1` |
| Pre-existing XAMPP datadir corruption | ⛔ documented | Cannot start without crash; left untouched, backed up. |
| Historical cloud data migration | ⛔ prohibited | No local export exists; cloud DB was never contacted. |

## Phase B - Security, sessions, RBAC, company isolation

| Item | Status | Evidence |
|---|---|---|
| Session verification in proxy | ✅ | 401 without session |
| Forced password change gate | ✅ | 403 until changed |
| Origin/CSRF validation for unsafe methods | ✅ | foreign Origin → 403 |
| Header spoofing protection | ✅ | spoofed `x-user-*` → 401 |
| Login throttling + generic errors | ✅ | `lib/rateLimit.ts` |
| Session rotation on password change | ✅ | new JWT issued, must-change cookie cleared; verified by API test and Playwright E2E (login → forced change → dashboard) |
| Server-side RBAC helper (`getAuthUser`, `can`, `requirePermission`) | ✅ | `lib/rbac.ts`, used by DMR APIs |
| Server-side RBAC on all APIs | ✅ | central deny-by-default map in `proxy.ts` (`lib/routePermissions.ts`) + per-handler checks; 17/17 security tests (`tests/security/rbac-isolation.mjs`) |
| Company isolation (new modules) | ✅ | company always from membership; cross-company MREQ read → 404, DMR rows scoped (isolation bug found and fixed) |
| Session revocation | ✅ | `sessionVersion` in JWT vs DB; logout/password change bump it; old token → 401 verified |
| Immediate deactivation/permission enforcement | ✅ | fresh DB read per request; tests pass |
| Server-side RBAC inventory doc | ✅ | `docs/RBAC_MATRIX.md` + `docs/SECURITY_VERIFICATION_REPORT.md` |
| Legacy table row-level company scoping | ✅ | All legacy resources scoped to membership company: products, warehouses, inventory, suppliers, contractors (+history), stock-movements, stock-issues, stock-transfers, supply-receipts, users, roles, notifications, audit-logs. Stock mutation paths route through the central engine. Privilege-escalation holes closed (self-promotion, last-admin delete, forged audit/dismiss entries). |
| CSP header | ⬜ | planned |

## Phase C - Master data + DMR register/reconciliation
| Item | Status | Evidence |
|---|---|---|
| DMR staging schema (batches/rows/exceptions/mapping/links) | ✅ | migration 0002 |
| DMR import CLI (validation, dedupe flagging, financial reconciliation, private file copy) | ✅ | 1,889 lines, 2,232 exceptions; idempotent re-run refused |
| DMR Register UI + API (filters, pagination, drilldown) | ✅ | `/dmr`, `/api/dmr/rows` (total 1889 verified) |
| DMR Reconciliation UI + API (summary, filters, resolve) | ✅ | `/dmr/reconciliation`, `/api/dmr/exceptions` (PATCH resolve verified then reverted) |
| Master data modules (categories, UOM) | ✅ | `database/migrations/0007_masters.sql`; `/admin/masters` UI; `/api/masters/{categories,uoms}` with allowlisted entities, duplicate prevention, soft archive; **11/11 integration tests** (CRUD, 409 duplicates, cross-company 404, staff 403). Remaining masters (branches, departments, projects, brands, bins, tax, terms, reason codes) ⬜ |

## Phase D - Procurement & material documents

Shared engines (migration 0003):
| Item | Status | Evidence |
|---|---|---|
| Atomic stock posting service (locks, idempotency, non-negative buckets, ledger) | ✅ | `services/stockService.ts`; 15/15 concurrency tests incl. 2 parallel issues from 100 → exactly one succeeds, never negative, balance=ledger |
| Document sequence allocation | ✅ | `services/sequenceService.ts`; 20 concurrent allocations → all unique |
| Maker–checker approval engine | ✅ | `services/approvalService.ts`; self-approval 403, double approval 409 verified |
| MREQ / PO / GRN document tables | ✅ | schema applied (migration 0003) |
| Gate Entry | ✅ | `gate_entries` (migration 0009), `/gate-entry` UI, `/api/gate-entries` (+`[id]` exit/cancel); no stock impact; **9/9 integration checks** (generated GE number, exit-once 409, cross-company 404, staff 403) |
| MRN (Material Received Note) | ✅ | MRN number allocated per receipt on the SAME GRN transaction (no duplicate posting), MRN fields (mrnDate, billDate, store entry, project name/address), A4 MRN print template (`/grn/[id]/mrn`) with Store Manager / Project Manager / GM Project signatures, private multi-attachment upload (JPG/PNG/WEBP/PDF with magic-byte validation, SHA-256 dedupe, company ownership on download); **11/11 security tests** (`tests/integration/mrn-attachments.mjs`) |
| Local OCR extraction | ⛔ documented | No local OCR engine (Tesseract/PaddleOCR) is installed in this environment; manual entry workflow is fully functional - OCR can be plugged in later without changing the data model |
| MREQ module (API + UI, maker–checker) | ✅ | `/mreq` page; create → submit → self-approve 403 → checker approve → double approve 409 |
| PO module (API) | ✅ | create → submit → approve → issue verified over HTTP |
| GRN module (API, atomic posting) | ✅ | over-receipt 409; posted; double post 409; concurrent post exactly one wins; inventory 35 available / 3 damaged, ledger matches, PO counters + status updated |
| GRN / PO UI pages | ✅ | `/po` (list, create, approve/issue, receipt tracking, linked GRNs) and `/grn` (list, create against PO with preloaded lines, accepted/rejected/damaged, post-to-stock). Both pages 200; 24/24 integration checks re-passed after central RBAC.

Integration evidence: `tests/integration/procurement-flow.mjs` - **24/24 checks passed** against the running app + real MariaDB.

MREQ reservations (stock reservation) ⬜ · PR ✅ (`/pr` UI + APIs, maker-checker, company-scoped; 10/10 integration checks) · RFQ/quotation ⬜ · Gate entry ⬜ · Quality inspection ⬜ · MIS ⬜ · Material return ⬜ · Consumption ⬜ · Approval UI ✅ (`/approvals` inbox with approve/reject, company-scoped; 7/7 integration checks) · Document sequences UI ✅ (`/admin/sequences`: prefix/width config, preview, audit; 9/9 integration checks)

## Phase E - Warehouse operations, reports, exports

Transfer upgrade (in-transit) ⬜ · Purchase return ⬜ · Physical count ⬜ · Adjustments/damage/loss/scrap ⬜ · Supplier invoice tracking ⬜ · Weighted-average costing ⬜ · Reports ⬜ · PDF/Excel exports ⬜ · Notification worker ⬜ · Backup UI ⬜

## Phase F - Final gates

Backup management ✅ (`scripts/local-backup.mjs`: DB dump + private files + manifest with SHA-256 checksums, retention; `scripts/local-restore-check.mjs`: scratch-DB restore drill **10/10 PASS** - checksum, attachment integrity, table/row counts, DMR bill total, ledger balance) · Local startup/shutdown ✅ (`scripts/erp-control.ps1 start|stop|status` - verified app responds on localhost). Notification worker ✅ (`scripts/notification-worker.mjs`: low/out-of-stock, overdue PO, stale approvals; idempotent deterministic IDs + MySQL named lock; **6/6 tests** incl. concurrent runs). Backup management UI ⬜ · MariaDB LTS upgrade plan execution ⬜.

| Gate | Status | Evidence |
|---|---|---|
| `npx tsc --noEmit` | ✅ | exit 0 |
| `npx eslint` (new/touched files) | ✅ | exit 0 |
| `npm run build` | ✅ | production build succeeded |
| `npm start` on localhost | ✅ | http://localhost:3000 → `/login` 200 |
| API regression (existing modules) | ✅ | 23/23 checks |
| DMR import acceptance numbers | ✅ | see `docs/DMR_WORKBOOK_AUDIT.md` |
| Security negative tests | ✅ | 401/403/404 checks listed in acceptance report |
| Unit/integration/concurrency/Playwright suites | 🟡 | concurrency engine suite 15/15 ✅; Playwright E2E for login → forced password change → redirect ✅; broader suites not written yet |
| Full ERP module acceptance | ⬜ | production modules not built yet |

## Next safe action

MariaDB 10.4.32 is end-of-life: prepare an isolated-instance upgrade to a maintained MariaDB LTS (never in place, only with verified backups - see KNOWN_LIMITATIONS). Then scope legacy API queries by `companyId` (columns already added in migration 0005), then continue the approval/sequence/inventory engines into MREQ → PO → GRN UI flows.
