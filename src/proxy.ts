import { convexAuthNextjsMiddleware } from '@convex-dev/auth/nextjs/server';
import { NextResponse } from 'next/server';

// Convex Auth cookie/token exchange. No route is gated: the app is usable anonymously.
// Without NEXT_PUBLIC_CONVEX_URL (local practice-only mode) this is a no-op.
const withAuth = process.env.NEXT_PUBLIC_CONVEX_URL ? convexAuthNextjsMiddleware() : null;

export default function proxy(request: Parameters<NonNullable<typeof withAuth>>[0], event: Parameters<NonNullable<typeof withAuth>>[1]) {
  return withAuth ? withAuth(request, event) : NextResponse.next();
}

export const config = { matcher: ['/((?!.*\\..*|_next).*)', '/', '/(api|trpc)(.*)'] };
