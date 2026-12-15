import { NextResponse, type NextRequest } from 'next/server';

/**
 * Cheap edge gate: private routes need the httpOnly refresh cookie to exist.
 * The API still verifies every request; this only avoids flashing app chrome
 * to signed-out visitors and sends signed-in users past the auth pages.
 */
const PRIVATE = ['/dashboard', '/w/', '/settings', '/onboarding'];
const AUTH_PAGES = ['/login', '/register'];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has('refreshToken');

  if (!hasSession && PRIVATE.some((p) => pathname === p || pathname.startsWith(p))) {
    const url = new URL('/login', req.url);
    url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }

  if (hasSession && AUTH_PAGES.includes(pathname) && !req.nextUrl.searchParams.has('error')) {
    return NextResponse.redirect(new URL('/dashboard', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard', '/w/:path*', '/settings/:path*', '/onboarding', '/login', '/register'],
};
