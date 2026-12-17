# Security Verification Report

Date: 17 December 2026 · Environment: localhost only · Evidence: actual test runs, not claims.

## Enforcement architecture

All requests pass through `proxy.ts` (Node.js runtime in Next 16) which now performs, on every request:

1. **Authentication** - signed JWT session cookie; public routes only `/login`, `/api/auth/login`.
2. **Fresh account state** - user row re-read from MariaDB each request: `status = ACTIVE` required.
3. **Session revocation** - JWT carries a session version (`sv`) that must equal `users.sessionVersion`. Logout and password change bump it, killing all previously issued tokens.
4. **Forced password change** - bootstrap/reset accounts are gated to the change-password flow.
5. **Company membership** - `companyId` always derived from an ACTIVE `company_memberships` row, never from client input (`x-company-id` is stripped and re-derived).
6. **Deny-by-default authorization** - `lib/routePermissions.ts` maps every API prefix to a module permission and every mapped page to a view permission; unmapped `/api/*` paths are rejected with 403. Method → action mapping (GET=view, POST=add, PUT/PATCH=edit, DELETE=delete). ADMIN bypasses module checks but is still bound to its company membership.
7. **CSRF/origin validation** - unsafe methods rejected when `Origin` host differs from request host.
8. **Header spoofing protection** - `x-user-*`/`x-company-id` from clients are deleted before verified values are injected.

Route handlers additionally re-verify (`lib/rbac.ts` `getAuthUser` + `requirePermission`), so the proxy is not the sole authorization boundary.

## Verified test evidence (`tests/security/rbac-isolation.mjs` - 17/17 PASS)

| Check | Result |
|---|---|
| STAFF without permission → `/api/users` | 403 |
| STAFF with `products.view` → `/api/products` | 200 |
| STAFF without `products.add` → create product | 403 |
| Unmapped API path `/api/secret-admin` | 403 |
| STAFF → `/api/audit-logs` | 403 |
| Unauthorized page `/users` | 307 redirect |
| Company A creates MREQ; Company B reads it by ID | 404 |
| Company B list does not contain Company A MREQ | pass |
| Company B sees zero DMR rows (found + fixed a missing company filter) | pass |
| Spoofed `x-company-id` header ignored | pass |
| Old token rejected after session version bump | 401 |
| Deactivated user rejected immediately | 401 |
| Permission removal enforced immediately | 403 |

Earlier checks (still passing): no session → 401, spoofed `x-user-*` only → 401, foreign Origin → 403, must-change gate → 403, `/api/migrate` → closed, file path traversal → blocked.

## Fixed findings

- **DMR rows/exceptions were not company-scoped** (caught by the isolation test): both queries now filter `batchId IN (SELECT id FROM dmr_import_batches WHERE companyId = ?)`.
- Change-password endpoint previously trusted `userId` from the request body; identity now comes only from the verified session.
- Sessions are rotated and revoked on password change/logout.

## Database security (verified 17 December 2026)

| Control | Result |
|---|---|
| root account | Strong generated password; non-loopback `root@shivajitiwari` dropped |
| Runtime user `erp_app` | SELECT/INSERT/UPDATE/DELETE only - CREATE/ALTER/DROP/GRANT all denied (tested) |
| Migration user `erp_migrator` | DDL on the ERP schema only; used by `npm run db:migrate` |
| Backup user `erp_backup` | SELECT/LOCK TABLES/SHOW VIEW/EVENT/TRIGGER only |
| MariaDB binding | Loopback (127.0.0.1:3306) |
| Apache / phpMyAdmin | Loopback only (`Listen 127.0.0.1:80`); phpMyAdmin config password synced |
| Next.js | Bound to `127.0.0.1` (`next dev/start -H 127.0.0.1`) |
| Secrets | `.env` gitignored (mode 0600), never printed; backups kept in protected local folders |
| MariaDB EOL | 10.4.32 is unsupported - isolated-LTS upgrade plan required (not an in-place upgrade) |

## Residual risks / not yet done

- Legacy tables (products, warehouses, ...) still have no `companyId` column, so data isolation for those tables relies on membership-level access, not row-level scoping. Schema scoping is planned.
- JWT is still used (revocable via session version); opaque server-side sessions table exists (`user_sessions`) but is not yet the primary mechanism.
- CSP header not yet configured.
- Rate limiting is in-memory (resets on restart).
- SUPER_ADMIN/Company-Admin separation is modeled (`isCompanyAdmin`, platform routes) but platform management UI is not built yet.
- Local OS administrators can read the database and files - outside application-level guarantees.
