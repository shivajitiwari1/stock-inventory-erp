import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { d1Run } from '@/lib/d1';
import { COOKIE_NAME, MUST_CHANGE_COOKIE } from '@/lib/session';

export async function POST(request: NextRequest) {
  // Server-side revocation: bump the session version so every issued token dies.
  const userId = request.headers.get('x-user-id');
  if (userId) {
    try {
      await d1Run('UPDATE users SET sessionVersion = sessionVersion + 1 WHERE id = ?', [userId]);
    } catch {
      // Still clear the client cookies below.
    }
  }

  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
  cookieStore.delete(MUST_CHANGE_COOKIE);

  return NextResponse.json({ ok: true });
}
