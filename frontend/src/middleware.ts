import { NextRequest, NextResponse } from 'next/server';

const PUBLIC_ROUTES = ['/login', '/register', '/admin/login', '/admin/forgot-password', '/forgot-password'];

const READ_ONLY_BLOCKED_ADMIN_ROUTES = ['/admin/dashboard', '/admin/ubah-status', '/admin/riwayat', '/admin/kata-kunci'];

const PROTECTED_ROUTES = [
  '/buat-laporan',
  '/riwayat-laporan',
  '/status-laporan',
  '/ubah-pengajuan',
  '/lihat-status',
  '/profile',
  '/admin',
];

interface CookieSessionUser {
  role?: string | null;
  jabatan?: string | null;
  role_detail?: string | null;
  jabatan_label?: string | null;
  username?: string | null;
}

function parseSessionCookie(raw?: string): CookieSessionUser | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CookieSessionUser | null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function isReadOnlyAdminSession(user: CookieSessionUser | null): boolean {
  if (!user) return false;

  const jabatan = (user.jabatan ?? '').trim().toLowerCase();
  const roleDetail = (user.role_detail ?? '').trim().toUpperCase();
  const label = (user.jabatan_label ?? '').trim().toLowerCase();
  const username = (user.username ?? '').trim().toLowerCase();

  return (
    roleDetail === 'BOTH' ||
    jabatan === 'wakil_rektor_ii' ||
    jabatan === 'kepala_blu' ||
    jabatan === 'kepala_bps' ||
    label.includes('wakil rektor') ||
    label.includes('kepala biro') ||
    username === 'admin.wr2' ||
    username === 'admin.wakil_rektor_ii' ||
    username === 'kepala.blu' ||
    username === 'kepala.bps' ||
    username === 'admin.kepala_blu' ||
    username === 'admin.kepala_bps'
  );
}

function isBlockedForReadOnlyAdmin(pathname: string): boolean {
  if (pathname === '/admin' || pathname === '/admin/') {
    return true;
  }

  return READ_ONLY_BLOCKED_ADMIN_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

function isProtectedRoute(pathname: string) {
  return PROTECTED_ROUTES.some((route) => {
    if (route === '/admin') {
      return pathname === '/admin' || pathname.startsWith('/admin/');
    }

    return pathname === route || pathname.startsWith(`${route}/`);
  });
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/_next') || pathname.startsWith('/api') || pathname.includes('.')) {
    return NextResponse.next();
  }

  const authToken = request.cookies.get('auth_token')?.value;
  const adminToken = request.cookies.get('admin_token')?.value;
  const userCookieRaw = request.cookies.get('user_session')?.value;
  const adminCookieRaw = request.cookies.get('admin_session')?.value;

  const parsedUserCookie = parseSessionCookie(userCookieRaw);
  const parsedAdminCookie =
    parseSessionCookie(adminCookieRaw) ??
    (!adminCookieRaw && adminToken && parsedUserCookie?.role === 'Admin'
      ? parsedUserCookie
      : null);

  const hasValidUserAuth = Boolean(
    authToken && parsedUserCookie && parsedUserCookie.role !== 'Admin'
  );
  const hasValidAdminAuth = Boolean(
    adminToken && parsedAdminCookie && parsedAdminCookie.role === 'Admin'
  );

  if (PUBLIC_ROUTES.includes(pathname)) {
    return NextResponse.next();
  }

  if (pathname === '/') {
    if (hasValidUserAuth) {
      return NextResponse.redirect(new URL('/buat-laporan', request.url));
    }

    if (hasValidAdminAuth) {
      const adminHome = isReadOnlyAdminSession(parsedAdminCookie)
        ? '/admin/prioritas'
        : '/admin/dashboard';
      return NextResponse.redirect(new URL(adminHome, request.url));
    }

    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (isProtectedRoute(pathname)) {
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      if (!hasValidAdminAuth) {
        return NextResponse.redirect(new URL('/admin/login', request.url));
      }

      if (isReadOnlyAdminSession(parsedAdminCookie) && isBlockedForReadOnlyAdmin(pathname)) {
        return NextResponse.redirect(new URL('/admin/prioritas', request.url));
      }

      return NextResponse.next();
    }

    if (!hasValidUserAuth) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|public).*)'],
};
