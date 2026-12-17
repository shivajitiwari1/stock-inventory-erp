# RBAC Matrix

Legend: ✅ allowed · ⛔ denied · 🔒 requires explicit permission entry

Roles: **ADMIN** (Company Admin - full access within its company) · **INVENTORY_MANAGER** · **STAFF** · custom roles via `roles` table.

Server enforcement: `proxy.ts` (deny-by-default route map) + `lib/rbac.ts` per-handler checks. UI menus mirror these rules but are never the only gate.

## Module access (page key → API prefix → page)

| Module | Page key | API prefix | UI page |
|---|---|---|---|
| Dashboard | `dashboard` | `/api/dashboard` | `/` |
| Products | `products` | `/api/products` | `/products` |
| Inventory | `inventory` | `/api/inventory` | `/inventory` |
| Warehouses | `warehouses` | `/api/warehouses` | `/warehouses` |
| Suppliers | `suppliers` | `/api/suppliers` | `/suppliers` |
| Contractors | `contractors` | `/api/contractors` | `/contractors` |
| Stock management | `stock-management` | `/api/stock-movements` | `/stock-management` |
| Stock issues | `stock-issues` | `/api/stock-issues` | `/stock-issues` |
| Stock transfers | `stock-transfers` | `/api/stock-transfers` | `/stock-transfers` |
| Supply receipts | `supply-receipts` | `/api/supply-receipts` | `/supply-receipts` |
| Users & roles | `users` | `/api/users`, `/api/roles` | `/users` |
| Notifications | `notifications` | `/api/notifications` | `/notifications` |
| Audit logs | `audit-logs` | `/api/audit-logs` | `/audit-logs` |
| Reports | `reports` | `/api/reports` | `/reports` |
| DMR register | `dmr` | `/api/dmr` | `/dmr`, `/dmr/reconciliation` |
| Material requisition | `mreq` | `/api/mreq` | `/mreq` |
| Purchase order | `po` | `/api/po` | (API only for now) |
| GRN | `grn` | `/api/grn` | (API only for now) |

## Action matrix per role

| Action | ADMIN | INVENTORY_MANAGER | STAFF |
|---|---|---|---|
| View any mapped module | ✅ | 🔒 per `permissions[page].view` | 🔒 |
| Create (`add`) | ✅ | 🔒 | 🔒 |
| Edit (`edit`) | ✅ | 🔒 | 🔒 |
| Delete (`delete`) | ✅ | 🔒 | 🔒 |
| Approve (`approve`) - MREQ/PO/GRN posting | ✅ | 🔒 | ⛔ |
| Submit for approval | ✅ | 🔒 | 🔒 |
| Manage users/roles | ✅ | ⛔ (default) | ⛔ |
| Access unmapped API path | ⛔ (deny-by-default) | ⛔ | ⛔ |
| Access any other company's records | ⛔ | ⛔ | ⛔ |

Notes:
- ADMIN is a bypass for module permissions **inside its own company only**; cross-company access is always denied (company derived from membership).
- Self-approval is rejected for every role, including ADMIN.
- Deactivation, permission edits and session revocation take effect on the next request.
