import { NextRequest, NextResponse } from 'next/server';
import { d1Query, d1Run } from '@/lib/d1';
import { getAuthUser, requirePermission, handleApiError } from '@/lib/rbac';
import { asString } from '@/lib/validation';
import { MASTER_ENTITIES } from '../route';

type RouteContext = { params: Promise<{ entity: string; id: string }> };

const ALLOWED_FIELDS: Record<string, string[]> = {
  categories: ['name', 'parentId', 'status'],
  uoms: ['code', 'name', 'baseUomId', 'conversion', 'status'],
};

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const user = await getAuthUser(request);
    requirePermission(user, 'settings', 'edit');
    const { entity, id } = await context.params;
    const config = MASTER_ENTITIES[entity];
    if (!config) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const [existing] = await d1Query<Record<string, unknown>>(`SELECT * FROM ${config.table} WHERE id = ? AND companyId = ?`, [id, user.companyId]);
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const body = await request.json();
    const updates: Record<string, unknown> = {};
    for (const field of ALLOWED_FIELDS[entity]) {
      if (body[field] === undefined) continue;
      if (field === 'name' || field === 'code') {
        const v = asString(body[field], 150);
        if (!v) return NextResponse.json({ error: `${field} cannot be empty` }, { status: 400 });
        updates[field] = field === 'code' ? v.toUpperCase() : v;
      } else if (field === 'status') {
        updates[field] = body[field] === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      } else if (field === 'conversion') {
        const n = Number(body[field]);
        if (!Number.isFinite(n) || n <= 0) return NextResponse.json({ error: 'conversion must be positive' }, { status: 400 });
        updates[field] = n;
      } else {
        updates[field] = asString(body[field], 64);
      }
    }
    if (!Object.keys(updates).length) return NextResponse.json({ error: 'No fields to update' }, { status: 400 });

    const sets = Object.keys(updates).map((k) => `${k} = ?`).join(', ');
    await d1Run(
      `UPDATE ${config.table} SET ${sets} WHERE id = ? AND companyId = ?`,
      [...Object.values(updates), id, user.companyId]
    );

    const [row] = await d1Query(`SELECT * FROM ${config.table} WHERE id = ? AND companyId = ?`, [id, user.companyId]);
    return NextResponse.json(row);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'ER_DUP_ENTRY') return NextResponse.json({ error: 'Already exists' }, { status: 409 });
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const user = await getAuthUser(request);
    requirePermission(user, 'settings', 'delete');
    const { entity, id } = await context.params;
    const config = MASTER_ENTITIES[entity];
    if (!config) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const [existing] = await d1Query(`SELECT id FROM ${config.table} WHERE id = ? AND companyId = ?`, [id, user.companyId]);
    if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // Soft-archive: referenced masters must never be hard-deleted.
    await d1Run(`UPDATE ${config.table} SET status = 'INACTIVE' WHERE id = ? AND companyId = ?`, [id, user.companyId]);
    return NextResponse.json({ message: 'Archived' });
  } catch (err) {
    return handleApiError(err);
  }
}
