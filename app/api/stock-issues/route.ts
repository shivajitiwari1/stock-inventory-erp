import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket } from 'mysql2/promise';
import { d1Query, withTransaction } from '@/lib/d1';
import { getAuthUser } from '@/lib/rbac';
import { postStockEvent } from '@/services/stockService';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    const rows = await d1Query('SELECT * FROM stock_issues WHERE companyId = ? ORDER BY createdAt DESC', [user.companyId]);
    return NextResponse.json(rows);
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status) return NextResponse.json({ error: (error as Error).message }, { status });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    const body = await request.json();
    const now = new Date().toISOString();
    const dateStr = now.slice(0, 10).replace(/-/g, '');
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const id = `MI-${dateStr}-${suffix}`;
    const qty = Number(body.quantity);
    const returnedQty = Number(body.returnedQty ?? 0);
    const status = body.status || 'Issued';

    if (!Number.isFinite(qty) || qty <= 0) {
      return NextResponse.json({ error: 'quantity must be positive' }, { status: 400 });
    }
    if (!body.productId || !body.warehouseId) {
      return NextResponse.json({ error: 'productId and warehouseId are required' }, { status: 400 });
    }

    // Net quantity physically out of the warehouse for this issue.
    const netOut = stockIssueNetOut(status, qty, returnedQty);

    const row = await withTransaction(async (conn) => {
      const [product] = await conn.query<RowDataPacket[]>('SELECT id FROM products WHERE id = ? AND companyId = ?', [body.productId, user.companyId]);
      const [warehouse] = await conn.query<RowDataPacket[]>('SELECT id FROM warehouses WHERE id = ? AND companyId = ?', [body.warehouseId, user.companyId]);
      if (!product.length || !warehouse.length) {
        throw Object.assign(new Error('Unknown product or warehouse'), { status: 400 });
      }

      await conn.query(
        `INSERT INTO stock_issues
           (id, companyId, productId, productName, unit, warehouseId, contractorId, contractorName,
            quantity, purpose, issuedBy, status, notes, issueDate, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          user.companyId,
          body.productId,
          body.productName,
          body.unit || '',
          body.warehouseId,
          body.contractorId,
          body.contractorName,
          qty,
          body.gatePass || null,
          body.issuedBy || null,
          status,
          body.notes || null,
          body.issueDate,
          now,
          now,
        ]
      );

      if (netOut > 0) {
        await postStockEvent(conn, {
          companyId: user.companyId,
          productId: body.productId,
          warehouseId: body.warehouseId,
          bucket: 'AVAILABLE',
          qtyDelta: -netOut,
          sourceType: 'MIS',
          sourceId: id,
          actorId: user.id,
          actorName: user.name,
          idempotencyScope: `MIS:${id}:ISSUE`,
        });
      }

      const [created] = await conn.query<RowDataPacket[]>('SELECT * FROM stock_issues WHERE id = ?', [id]);
      return created[0];
    });

    return NextResponse.json(row, { status: 201 });
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status) return NextResponse.json({ error: (error as Error).message }, { status });
    return NextResponse.json({ error: 'Failed to create stock issue' }, { status: 500 });
  }
}

/**
 * Net quantity "out" (deducted from inventory) for a given status.
 * Fully Returned = 0 (all back), Partially Returned = qty - returnedQty, others = full qty.
 */
export function stockIssueNetOut(status: string, qty: number, returnedQty: number): number {
  if (status === 'Fully Returned') return 0;
  if (status === 'Partially Returned') return Math.max(0, qty - returnedQty);
  return qty;
}
