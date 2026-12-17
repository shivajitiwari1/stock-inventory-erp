import { NextRequest, NextResponse } from 'next/server';
import { RowDataPacket, PoolConnection } from 'mysql2/promise';
import { d1Query, withTransaction } from '@/lib/d1';
import { getAuthUser } from '@/lib/rbac';
import { postStockEvent } from '@/services/stockService';

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    const transfers = await d1Query('SELECT * FROM stock_transfers WHERE companyId = ? ORDER BY date DESC', [user.companyId]);
    return NextResponse.json(transfers);
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status) return NextResponse.json({ error: (error as Error).message }, { status });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** Resolve productId by name if not already known (company-scoped). */
async function resolveProductId(companyId: string, productId: string, productName: string): Promise<string> {
  if (productId) return productId;
  if (!productName) return '';
  const [prod] = await d1Query<{ id: string }>('SELECT id FROM products WHERE name = ? AND companyId = ? LIMIT 1', [productName, companyId]);
  return prod?.id ?? '';
}

/**
 * Apply or reverse a completed transfer through the central stock engine.
 * Must run inside a transaction on a checked-out connection.
 */
export async function applyInventory(
  conn: PoolConnection,
  opts: {
    companyId: string;
    actorId?: string | null;
    actorName?: string | null;
    productId: string;
    fromWhId: string;
    toWhId: string;
    qty: number;
    direction: 1 | -1; // 1 = apply (COMPLETED), -1 = reverse
    ref: string;
    nonce?: string;
  }
): Promise<void> {
  const { companyId, productId, fromWhId, toWhId, qty, direction, ref } = opts;
  if (!productId || !fromWhId || !toWhId || fromWhId === toWhId || !(qty > 0)) return;

  const common = {
    companyId,
    productId,
    sourceId: ref,
    actorId: opts.actorId ?? null,
    actorName: opts.actorName ?? null,
  };
  const n = opts.nonce ?? '1';

  if (direction === 1) {
    await postStockEvent(conn, { ...common, warehouseId: fromWhId, bucket: 'AVAILABLE', qtyDelta: -qty, sourceType: 'STN-OUT', idempotencyScope: `STN:${ref}:OUT:${n}` });
    await postStockEvent(conn, { ...common, warehouseId: toWhId, bucket: 'AVAILABLE', qtyDelta: qty, sourceType: 'STN-IN', idempotencyScope: `STN:${ref}:IN:${n}` });
  } else {
    await postStockEvent(conn, { ...common, warehouseId: toWhId, bucket: 'AVAILABLE', qtyDelta: -qty, sourceType: 'STN-REV-OUT', idempotencyScope: `STN:${ref}:REV-OUT:${n}` });
    await postStockEvent(conn, { ...common, warehouseId: fromWhId, bucket: 'AVAILABLE', qtyDelta: qty, sourceType: 'STN-REV-IN', idempotencyScope: `STN:${ref}:REV-IN:${n}` });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    const body = await request.json();
    const id = `${Date.now()}${Math.random().toString(36).slice(2)}`;
    const date = new Date().toISOString();
    const status = body.status ?? 'PENDING';
    const qty = Number(body.quantity ?? 0);

    if (!Number.isFinite(qty) || qty <= 0) {
      return NextResponse.json({ error: 'quantity must be positive' }, { status: 400 });
    }
    if (!body.fromWarehouseId || !body.toWarehouseId) {
      return NextResponse.json({ error: 'fromWarehouseId and toWarehouseId are required' }, { status: 400 });
    }

    const created = await withTransaction(async (conn) => {
      const [warehouses] = await conn.query<RowDataPacket[]>(
        'SELECT id FROM warehouses WHERE id IN (?, ?) AND companyId = ?',
        [body.fromWarehouseId, body.toWarehouseId, user.companyId]
      );
      if (warehouses.length !== 2) {
        throw Object.assign(new Error('Unknown source or destination warehouse'), { status: 400 });
      }

      const productId = await resolveProductId(user.companyId, body.productId ?? '', body.productName ?? '');

      await conn.query(
        `INSERT INTO stock_transfers (id, companyId, fromWarehouseId, toWarehouseId, productName, productId, quantity, status, date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, user.companyId, body.fromWarehouseId, body.toWarehouseId, body.productName ?? null, productId, qty, status, date]
      );

      if (status === 'COMPLETED' && productId) {
        await applyInventory(conn, {
          companyId: user.companyId, actorId: user.id, actorName: user.name,
          productId, fromWhId: body.fromWarehouseId, toWhId: body.toWarehouseId,
          qty, direction: 1, ref: id,
        });
      }

      const [row] = await conn.query<RowDataPacket[]>('SELECT * FROM stock_transfers WHERE id = ?', [id]);
      return row[0];
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status) return NextResponse.json({ error: (error as Error).message }, { status });
    return NextResponse.json({ error: 'Failed to create transfer' }, { status: 500 });
  }
}
