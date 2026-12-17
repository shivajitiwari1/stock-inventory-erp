import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { d1Query, d1Run } from '@/lib/d1';
import { verifyPassword, hashPassword } from '@/lib/auth';
import { createSessionToken, COOKIE_NAME, MAX_AGE_SECONDS, MUST_CHANGE_COOKIE } from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    // Identity always comes from the verified session (set by proxy.ts),
    // never from the request body.
    const userId = request.headers.get('x-user-id');
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { currentPassword, newPassword } = await request.json();

    if (!currentPassword || !newPassword) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
    }

    if (newPassword.length < 8) {
      return NextResponse.json({ error: 'New password must be at least 8 characters' }, { status: 400 });
    }

    const rows = await d1Query<{ id: string; email: string; role: string; password: string; sessionVersion: number }>(
      'SELECT * FROM users WHERE id = ?',
      [userId]
    );
    if (rows.length === 0) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const user = rows[0];
    const passwordMatch = await verifyPassword(currentPassword, user.password);
    if (!passwordMatch) {
      return NextResponse.json({ error: 'Current password is incorrect' }, { status: 400 });
    }

    const newHash = await hashPassword(newPassword);
    await d1Run(
      'UPDATE users SET password = ?, mustChangePassword = 0, sessionVersion = sessionVersion + 1, updatedAt = ? WHERE id = ?',
      [newHash, new Date().toISOString(), userId]
    );

    // Rotate the session after a credential change (old tokens are revoked).
    const newSv = Number(user.sessionVersion ?? 0) + 1;
    const token = await createSessionToken({ userId: user.id, email: user.email, role: user.role, sv: newSv });
    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: MAX_AGE_SECONDS,
      path: '/',
    });
    cookieStore.delete(MUST_CHANGE_COOKIE);

    return NextResponse.json({ message: 'Password updated successfully' });
  } catch {
    return NextResponse.json({ error: 'Failed to update password' }, { status: 500 });
  }
}
