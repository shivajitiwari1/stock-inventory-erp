import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { d1Query } from '@/lib/d1';
import { getAuthUser } from '@/lib/rbac';

const ALLOWED_EXTENSIONS: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/**
 * Authorized download of privately stored files.
 * Files live outside public/ and are streamed only through this route
 * (protected by the session middleware). Path traversal and symlink escapes
 * are rejected.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: segments } = await params;
    const storageRoot = path.resolve(process.cwd(), process.env.STORAGE_PATH ?? './storage');
    const requested = path.resolve(storageRoot, segments.join('/'));

    if (!requested.startsWith(storageRoot + path.sep)) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const ext = path.extname(requested).toLowerCase();
    const mime = ALLOWED_EXTENSIONS[ext];
    if (!mime) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Ownership: receipt attachments are only served to the owning company.
    if (segments[0] === 'mrn' && segments[1]) {
      const user = await getAuthUser(request);
      const [grn] = await d1Query('SELECT id FROM grn_receipts WHERE id = ? AND companyId = ?', [segments[1], user.companyId]);
      if (!grn) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Resolve symlinks/reparse points and re-check containment.
    const real = fs.realpathSync(requested);
    const realRoot = fs.realpathSync(storageRoot);
    if (!real.startsWith(realRoot + path.sep)) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const stat = fs.statSync(real);
    if (!stat.isFile()) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const data = fs.readFileSync(real);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        'Content-Type': mime,
        'Content-Length': String(stat.size),
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${path.basename(real).replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}
