import { NextResponse, type NextRequest } from 'next/server';

/**
 * Cheap edge gate: private routes need the httpOnly refresh cookie to exist.
 * The API still verifies every request; this only avoids flashing app chrome
 * to signed-out visitors. The auth pages are not gated here: the cookie can't
 * tell a demo session from a real one, and demo visitors must be able to sign up.
 */
const PRIVATE = ['/dashboard', '/w/', '/settings', '/onboarding'];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has('refreshToken');

  if (!hasSession && PRIVATE.some((p) => pathname === p || pathname.startsWith(p))) {
    const url = new URL('/login', req.url);
    url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard', '/w/:path*', '/settings/:path*', '/onboarding'],
};
