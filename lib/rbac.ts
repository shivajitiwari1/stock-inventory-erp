import { NextRequest, NextResponse } from 'next/server';
import { d1Query } from '@/lib/d1';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  permissions: Record<string, Record<string, boolean>> | null;
  companyId: string;
}

/**
 * Loads the authenticated user from the verified session headers (set by
 * proxy.ts) and re-checks the account state on every sensitive request.
 */
export async function getAuthUser(request: NextRequest): Promise<AuthUser> {
  const id = request.headers.get('x-user-id');
  if (!id) throw new HttpError(401, 'Unauthorized');

  const rows = await d1Query<{ id: string; name: string; email: string; role: string; status: string; permissions: string | null }>(
    'SELECT id, name, email, role, status, permissions FROM users WHERE id = ?',
    [id]
  );
  const user = rows[0];
  if (!user || user.status !== 'ACTIVE') throw new HttpError(401, 'Unauthorized');

  let permissions = user.permissions;
  if (typeof permissions === 'string') {
    try { permissions = JSON.parse(permissions); } catch { permissions = null; }
  }

  // Company always comes from an active membership, never the client.
  const memberships = await d1Query<{ companyId: string }>(
    'SELECT companyId FROM company_memberships WHERE userId = ? AND status = ? ORDER BY createdAt ASC LIMIT 1',
    [user.id, 'ACTIVE']
  );
  if (!memberships[0]) throw new HttpError(403, 'No active company membership');

  return { ...user, permissions, companyId: memberships[0].companyId } as AuthUser;
}

export function can(user: AuthUser, page: string, action: string = 'view'): boolean {
  if (user.role === 'ADMIN') return true;
  const pagePerms = user.permissions?.[page];
  if (!pagePerms?.view) return false;
  return action === 'view' || Boolean(pagePerms?.[action]);
}

export function requirePermission(user: AuthUser, page: string, action: string = 'view'): void {
  if (!can(user, page, action)) throw new HttpError(403, 'Forbidden');
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  // Service-layer errors (e.g. ApprovalError, StockError) carry their own status.
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 600) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Request failed' },
      { status }
    );
  }
  console.error('API error:', err instanceof Error ? err.message : 'unknown');
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}

export function parsePagination(searchParams: URLSearchParams): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, Math.floor(Number(searchParams.get('page') ?? 1)) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(searchParams.get('pageSize') ?? 25)) || 25));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
