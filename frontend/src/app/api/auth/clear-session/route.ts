import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { isAdmin } = body as { isAdmin?: boolean };

    const response = NextResponse.json({ success: true });

    // Hapus hanya cookies milik scope yang logout (pelapor atau admin)
    const tokenName = isAdmin ? 'admin_token' : 'auth_token';
    const sessionCookieName = isAdmin ? 'admin_session' : 'user_session';

    response.cookies.delete(tokenName);
    response.cookies.delete(sessionCookieName);

    return response;
  } catch (error) {
    console.error('Clear session error:', error);
    return NextResponse.json(
      { error: 'Failed to clear session' },
      { status: 500 }
    );
  }
}
