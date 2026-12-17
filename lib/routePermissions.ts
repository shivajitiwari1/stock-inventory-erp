/**
 * Central API authorization map (deny-by-default).
 * Every /api path must match a rule here or an explicit allowlist entry in
 * proxy.ts, otherwise the request is rejected with 403.
 */
export interface RouteRule {
  prefix: string;
  page: string;
  /** Restrict to platform-level roles when true. */
  platformOnly?: boolean;
}

export const API_ROUTE_RULES: RouteRule[] = [
  { prefix: '/api/products', page: 'products' },
  { prefix: '/api/inventory', page: 'inventory' },
  { prefix: '/api/warehouses', page: 'warehouses' },
  { prefix: '/api/suppliers', page: 'suppliers' },
  { prefix: '/api/contractors', page: 'contractors' },
  { prefix: '/api/stock-movements', page: 'stock-management' },
  { prefix: '/api/stock-issues', page: 'stock-issues' },
  { prefix: '/api/stock-transfers', page: 'stock-transfers' },
  { prefix: '/api/supply-receipts', page: 'supply-receipts' },
  { prefix: '/api/users', page: 'users' },
  { prefix: '/api/roles', page: 'users' },
  { prefix: '/api/notifications', page: 'notifications' },
  { prefix: '/api/audit-logs', page: 'audit-logs' },
  { prefix: '/api/dashboard', page: 'dashboard' },
  { prefix: '/api/reports', page: 'reports' },
  { prefix: '/api/dmr', page: 'dmr' },
  { prefix: '/api/mreq', page: 'mreq' },
  { prefix: '/api/pr', page: 'pr' },
  { prefix: '/api/po', page: 'po' },
  { prefix: '/api/grn', page: 'grn' },
  { prefix: '/api/gate-entries', page: 'gate-entry' },
  { prefix: '/api/approvals', page: 'approvals' },
  { prefix: '/api/admin', page: 'settings' },
  { prefix: '/api/masters', page: 'settings' },
];

/** Session-authenticated endpoints that need no page permission. */
export const API_AUTH_ONLY = [
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/change-password',
  '/api/files',
];

/** Page paths mapped to the permission that guards their data. */
export const PAGE_ROUTE_RULES: RouteRule[] = [
  { prefix: '/products', page: 'products' },
  { prefix: '/inventory', page: 'inventory' },
  { prefix: '/warehouses', page: 'warehouses' },
  { prefix: '/suppliers', page: 'suppliers' },
  { prefix: '/contractors', page: 'contractors' },
  { prefix: '/stock-management', page: 'stock-management' },
  { prefix: '/stock-issues', page: 'stock-issues' },
  { prefix: '/stock-transfers', page: 'stock-transfers' },
  { prefix: '/supply-receipts', page: 'supply-receipts' },
  { prefix: '/users', page: 'users' },
  { prefix: '/notifications', page: 'notifications' },
  { prefix: '/audit-logs', page: 'audit-logs' },
  { prefix: '/reports', page: 'reports' },
  { prefix: '/alerts', page: 'alerts' },
  { prefix: '/dmr', page: 'dmr' },
  { prefix: '/mreq', page: 'mreq' },
  { prefix: '/pr', page: 'pr' },
  { prefix: '/gate-entry', page: 'gate-entry' },
  { prefix: '/approvals', page: 'approvals' },
  { prefix: '/admin', page: 'settings' },
];

export function matchRule(pathname: string, rules: RouteRule[]): RouteRule | null {
  let best: RouteRule | null = null;
  for (const rule of rules) {
    if (pathname === rule.prefix || pathname.startsWith(rule.prefix + '/')) {
      if (!best || rule.prefix.length > best.prefix.length) best = rule;
    }
  }
  return best;
}

export function actionForMethod(method: string): string {
  switch (method) {
    case 'GET':
    case 'HEAD':
    case 'OPTIONS':
      return 'view';
    case 'POST':
      return 'add';
    case 'PUT':
    case 'PATCH':
      return 'edit';
    case 'DELETE':
      return 'delete';
    default:
      return 'view';
  }
}
