import { NextRequest, NextResponse } from 'next/server';
import { d1Query, d1Run } from '@/lib/d1';
import { getAuthUser, requirePermission, handleApiError } from '@/lib/rbac';
import { asString } from '@/lib/validation';

export type EntityConfig = {
  table: 'categories' | 'uoms';
  required: string[];
  defaults: Record<string, unknown>;
  duplicateCheck: (fields: Record<string, unknown>) => { sql: string; params: unknown[] } | null;
};

// Allowlisted master entities - identifiers below are constants, never user input.
export const MASTER_ENTITIES: Record<string, EntityConfig> = {
  categories: {
    table: 'categories',
    required: ['name'],
    defaults: { parentId: null, status: 'ACTIVE' },
    duplicateCheck: (f) => ({ sql: 'SELECT id FROM categories WHERE companyId = ? AND name = ?', params: [f.companyId, f.name] }),
  },
  uoms: {
    table: 'uoms',
    required: ['code', 'name'],
    defaults: { baseUomId: null, conversion: null, status: 'ACTIVE' },
    duplicateCheck: (f) => ({ sql: 'SELECT id FROM uoms WHERE companyId = ? AND code = ?', params: [f.companyId, f.code] }),
  },
};

const ALLOWED_FIELDS: Record<string, string[]> = {
  categories: ['name', 'parentId', 'status'],
  uoms: ['code', 'name', 'baseUomId', 'conversion', 'status'],
};

export async function GET(request: NextRequest, context: { params: Promise<{ entity: string }> }) {
  try {
    const user = await getAuthUser(request);
    requirePermission(user, 'settings', 'view');
    const { entity } = await context.params;
    const config = MASTER_ENTITIES[entity];
    if (!config) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const rows = await d1Query(`SELECT * FROM ${config.table} WHERE companyId = ? ORDER BY name ASC`, [user.companyId]);
    return NextResponse.json(rows);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ entity: string }> }) {
  try {
    const user = await getAuthUser(request);
    requirePermission(user, 'settings', 'edit');
    const { entity } = await context.params;
    const config = MASTER_ENTITIES[entity];
    if (!config) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const body = await request.json();
    const fields: Record<string, unknown> = { companyId: user.companyId };
    for (const field of ALLOWED_FIELDS[entity]) {
      if (body[field] === undefined) continue;
      if (field === 'name' || field === 'code') {
        const v = asString(body[field], 150);
        if (!v) return NextResponse.json({ error: `${field} is required` }, { status: 400 });
        fields[field] = field === 'code' ? v.toUpperCase() : v;
      } else if (field === 'status') {
        fields[field] = body[field] === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      } else if (field === 'conversion') {
        const n = Number(body[field]);
        if (!Number.isFinite(n) || n <= 0) return NextResponse.json({ error: 'conversion must be positive' }, { status: 400 });
        fields[field] = n;
      } else {
        fields[field] = asString(body[field], 64);
      }
    }
    for (const [key, value] of Object.entries(config.defaults)) {
      if (fields[key] === undefined) fields[key] = value;
    }
    for (const req of config.required) {
      if (!fields[req]) return NextResponse.json({ error: `${req} is required` }, { status: 400 });
    }

    if (config.duplicateCheck) {
      const dup = config.duplicateCheck(fields);
      if (dup) {
        const existing = await d1Query(dup.sql, dup.params);
        if (existing.length) return NextResponse.json({ error: 'Already exists' }, { status: 409 });
      }
    }

    const id = `${entity.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const columns = ['id', ...Object.keys(fields)];
    const placeholders = columns.map(() => '?').join(', ');
    await d1Run(
      `INSERT INTO ${config.table} (${columns.join(', ')}) VALUES (${placeholders})`,
      [id, ...Object.values(fields)]
    );

    const [row] = await d1Query(`SELECT * FROM ${config.table} WHERE id = ? AND companyId = ?`, [id, user.companyId]);
    return NextResponse.json(row, { status: 201 });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'ER_DUP_ENTRY') return NextResponse.json({ error: 'Already exists' }, { status: 409 });
    return handleApiError(err);
  }
}
