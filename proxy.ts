import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, COOKIE_NAME, MUST_CHANGE_COOKIE } from '@/lib/session';
import { d1Query } from '@/lib/d1';
import { API_ROUTE_RULES, API_AUTH_ONLY, PAGE_ROUTE_RULES, matchRule, actionForMethod } from '@/lib/routePermissions';

const PUBLIC_ROUTES = ['/login', '/api/auth/login'];

const MUST_CHANGE_ALLOWED = [
  '/change-password',
  '/api/auth/change-password',
  '/api/auth/logout',
  '/api/auth/me',
];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originAllowed(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const o = new URL(origin);
    return o.host === (request.headers.get('host') ?? '');
  } catch {
    return false;
  }
}

function hasPermission(role: string, permissions: Record<string, Record<string, boolean>> | null, page: string, action: string): boolean {
  if (role === 'ADMIN') return true;
  const pagePerms = permissions?.[page];
  if (!pagePerms?.view) return false;
  return action === 'view' || Boolean(pagePerms[action]);
}

/**
 * Central request gate: authentication, account state, session revocation,
 * company membership and deny-by-default authorization for APIs and pages.
 * Runs on the Node.js runtime so it can consult the local database.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();

  if (pathname.startsWith('/_next') || pathname === '/favicon.ico' || pathname === '/icon.svg') {
    return NextResponse.next();
  }

  if (!SAFE_METHODS.has(method) && !originAllowed(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  if (PUBLIC_ROUTES.some((route) => pathname === route || pathname.startsWith(route + '/'))) {
    return NextResponse.next();
  }

  const token = request.cookies.get(COOKIE_NAME)?.value;
  const isApi = pathname.startsWith('/api/');

  if (!token) {
    if (isApi) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const session = await verifySessionToken(token);
  if (!session) {
    const res = isApi
      ? NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      : NextResponse.redirect(new URL('/login', request.url));
    res.cookies.delete(COOKIE_NAME);
    return res;
  }

  // Fresh account state on every request: deactivation and revocation are immediate.
  const users = await d1Query<{ id: string; role: string; status: string; permissions: string | null; sessionVersion: number }>(
    'SELECT id, role, status, permissions, sessionVersion FROM users WHERE id = ?',
    [session.userId]
  );
  const user = users[0];
  if (!user || user.status !== 'ACTIVE' || Number(user.sessionVersion ?? 0) !== Number(session.sv ?? 0)) {
    const res = isApi
      ? NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      : NextResponse.redirect(new URL('/login', request.url));
    res.cookies.delete(COOKIE_NAME);
    return res;
  }

  let permissions: Record<string, Record<string, boolean>> | null = null;
  if (typeof user.permissions === 'string') {
    try { permissions = JSON.parse(user.permissions); } catch { permissions = null; }
  }

  // Forced password change gate.
  const mustChange = request.cookies.get(MUST_CHANGE_COOKIE)?.value === '1';
  if (mustChange && !MUST_CHANGE_ALLOWED.some((route) => pathname === route || pathname.startsWith(route + '/'))) {
    if (isApi) return NextResponse.json({ error: 'Password change required' }, { status: 403 });
    return NextResponse.redirect(new URL('/change-password', request.url));
  }

  // Company membership (business routes only; never trusted from the client).
  let companyId = '';
  const needsCompany = !API_AUTH_ONLY.some((route) => pathname === route || pathname.startsWith(route + '/'));
  if (needsCompany) {
    const memberships = await d1Query<{ companyId: string }>(
      'SELECT companyId FROM company_memberships WHERE userId = ? AND status = ? ORDER BY createdAt ASC LIMIT 1',
      [user.id, 'ACTIVE']
    );
    if (!memberships[0]) {
      return isApi
        ? NextResponse.json({ error: 'No active company membership' }, { status: 403 })
        : NextResponse.redirect(new URL('/login', request.url));
    }
    companyId = memberships[0].companyId;
  }

  // Deny-by-default authorization for APIs.
  if (isApi) {
    const authOnly = API_AUTH_ONLY.some((route) => pathname === route || pathname.startsWith(route + '/'));
    if (!authOnly) {
      const rule = matchRule(pathname, API_ROUTE_RULES);
      if (!rule) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      const action = actionForMethod(method);
      if (!hasPermission(user.role, permissions, rule.page, action)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }
  } else {
    // Page-level authorization (deny-by-default for mapped sections).
    const rule = matchRule(pathname, PAGE_ROUTE_RULES);
    if (rule && !hasPermission(user.role, permissions, rule.page, 'view')) {
      return NextResponse.redirect(new URL('/', request.url));
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete('x-user-id');
  requestHeaders.delete('x-user-email');
  requestHeaders.delete('x-user-role');
  requestHeaders.delete('x-company-id');
  requestHeaders.set('x-user-id', session.userId);
  requestHeaders.set('x-user-email', session.email);
  requestHeaders.set('x-user-role', user.role);
  requestHeaders.set('x-company-id', companyId);

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
