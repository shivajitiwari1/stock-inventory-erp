import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2/promise';
import { withTransaction } from '@/lib/d1';
import { getAuthUser } from '@/lib/rbac';
import { hashPassword } from '@/lib/auth';

type RouteContext = { params: Promise<{ id: string }> };

interface UserRow extends RowDataPacket {
  id: string; role: string; status: string; permissions: string | null; password: string;
  name: string; email: string; lastLogin: string | null;
}

function parseUser(row: UserRow) {
  return {
    ...row,
    password: undefined,
    permissions: row.permissions ? JSON.parse(row.permissions) : {},
  };
}

function errorResponse(error: unknown) {
  const status = (error as { status?: number })?.status;
  if (status) return NextResponse.json({ error: (error as Error).message }, { status });
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  try {
    const user = await getAuthUser(request);
    const rows = await withTransaction((conn) =>
      conn.query<UserRow[]>('SELECT * FROM users WHERE id = ? AND companyId = ?', [id, user.companyId]).then(([r]) => r)
    );
    if (!rows.length) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    return NextResponse.json(parseUser(rows[0]));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  try {
    const caller = await getAuthUser(request);
    const body = await request.json();

    const updated = await withTransaction(async (conn) => {
      const [rows] = await conn.query<UserRow[]>('SELECT * FROM users WHERE id = ? AND companyId = ? FOR UPDATE', [id, caller.companyId]);
      const existing = rows[0];
      if (!existing) throw Object.assign(new Error('User not found'), { status: 404 });

      const isSelf = existing.id === caller.id;
      const newRole = body.role ?? existing.role;

      // No self-promotion / no editing admins unless you are an admin.
      if (isSelf && newRole !== existing.role) {
        throw Object.assign(new Error('You cannot change your own role'), { status: 403 });
      }
      if ((existing.role === 'ADMIN' || newRole === 'ADMIN') && caller.role !== 'ADMIN') {
        throw Object.assign(new Error('Only an administrator can manage administrator accounts'), { status: 403 });
      }

      let passwordHash = existing.password;
      let mustChange = 0;
      let bumpSession = 0;
      if (body.newPassword) {
        if (String(body.newPassword).length < 8) {
          throw Object.assign(new Error('Password must be at least 8 characters'), { status: 400 });
        }
        passwordHash = await hashPassword(body.newPassword);
        mustChange = 1;
        bumpSession = 1; // revoke existing sessions on admin reset
      }
      if (body.status === 'INACTIVE' && existing.status !== 'INACTIVE') bumpSession = 1;

      const now = new Date().toISOString();
      await conn.query(
        `UPDATE users SET name = ?, email = ?, password = ?, role = ?, status = ?,
         updatedAt = ?, permissions = ?, mustChangePassword = GREATEST(mustChangePassword, ?),
         sessionVersion = sessionVersion + ?
         WHERE id = ? AND companyId = ?`,
        [
          body.name ?? existing.name,
          body.email ?? existing.email,
          passwordHash,
          newRole,
          body.status ?? existing.status,
          now,
          typeof body.permissions === 'string'
            ? body.permissions
            : JSON.stringify(body.permissions ?? (existing.permissions ? JSON.parse(existing.permissions) : {})),
          mustChange,
          bumpSession,
          id,
          caller.companyId,
        ]
      );

      const [after] = await conn.query<UserRow[]>('SELECT * FROM users WHERE id = ? AND companyId = ?', [id, caller.companyId]);
      return after[0];
    });

    return NextResponse.json(parseUser(updated));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  try {
    const caller = await getAuthUser(request);

    await withTransaction(async (conn) => {
      const [rows] = await conn.query<UserRow[]>('SELECT * FROM users WHERE id = ? AND companyId = ? FOR UPDATE', [id, caller.companyId]);
      const existing = rows[0];
      if (!existing) throw Object.assign(new Error('User not found'), { status: 404 });
      if (existing.id === caller.id) throw Object.assign(new Error('You cannot delete your own account'), { status: 403 });

      if (existing.role === 'ADMIN') {
        const [admins] = await conn.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM users WHERE companyId = ? AND role = ? AND status = ?', [caller.companyId, 'ADMIN', 'ACTIVE']);
        if (Number(admins[0].cnt) <= 1) {
          throw Object.assign(new Error('Cannot delete the last active administrator'), { status: 409 });
        }
      }

      await conn.query('DELETE FROM company_memberships WHERE userId = ?', [id]);
      await conn.query('DELETE FROM users WHERE id = ? AND companyId = ?', [id, caller.companyId]);
    });

    return NextResponse.json({ message: 'User deleted successfully' });
  } catch (error) {
    return errorResponse(error);
  }
}
