import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { d1Query, d1Run } from '@/lib/d1';
import { verifyPassword } from '@/lib/auth';
import { createSessionToken, COOKIE_NAME, MAX_AGE_SECONDS, MUST_CHANGE_COOKIE } from '@/lib/session';
import { rateLimit, resetRateLimit } from '@/lib/rateLimit';

function clientIp(request: NextRequest): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? request.headers.get('x-real-ip')
    ?? 'local';
}

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const ip = clientIp(request);
    const limitKey = `login:${ip}:${normalizedEmail}`;
    const limit = rateLimit(limitKey, 10, 15 * 60 * 1000);
    if (!limit.ok) {
      return NextResponse.json(
        { error: 'Too many login attempts. Try again later.' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } }
      );
    }

    const rows = await d1Query<{
      id: string; name: string; email: string; password: string; role: string;
      status: string; permissions: string | null; mustChangePassword: number;
      sessionVersion: number; lastLogin: string | null; createdAt: string; updatedAt: string;
    }>(
      'SELECT * FROM users WHERE email = ?',
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const user = rows[0];

    if (user.status !== 'ACTIVE') {
      return NextResponse.json({ error: 'Account is inactive' }, { status: 403 });
    }

    const passwordMatch = await verifyPassword(password, user.password);
    if (!passwordMatch) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    resetRateLimit(limitKey);

    // Issue a signed session cookie (httpOnly - inaccessible to JS)
    const token = await createSessionToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      sv: Number(user.sessionVersion ?? 0),
    });

    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: MAX_AGE_SECONDS,
      path: '/',
    });
    cookieStore.set(MUST_CHANGE_COOKIE, user.mustChangePassword ? '1' : '0', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: MAX_AGE_SECONDS,
      path: '/',
    });

    await d1Run('UPDATE users SET lastLogin = ? WHERE id = ?', [new Date().toISOString(), user.id]);

    // Never return the password hash to the client
    const safeUser: Record<string, unknown> = { ...user };
    delete safeUser.password;
    delete safeUser.mustChangePassword;
    if (typeof safeUser.permissions === 'string') {
      try { safeUser.permissions = JSON.parse(safeUser.permissions); } catch { safeUser.permissions = null; }
    }

    return NextResponse.json(safeUser);
  } catch {
    return NextResponse.json({ error: 'Login failed' }, { status: 500 });
  }
}
