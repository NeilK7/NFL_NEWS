import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const ALLOWED_NATIVE_ORIGINS = new Set([
  "capacitor://localhost",
  "ionic://localhost",
  "http://localhost",
  "https://localhost",
]);

export function middleware(request: NextRequest) {
  // 1. Block spoofed internal Next.js middleware bypass headers (defense-in-depth)
  if (request.headers.has("x-middleware-subrequest")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { pathname } = request.nextUrl;

  // 2. Enforce Same-Origin / CSRF check on state-changing API requests
  if (
    pathname.startsWith("/api/") &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(request.method.toUpperCase())
  ) {
    const origin = request.headers.get("origin");
    if (origin) {
      const host = request.headers.get("host") || "";
      let isAllowed = ALLOWED_NATIVE_ORIGINS.has(origin);

      if (!isAllowed) {
        try {
          const originUrl = new URL(origin);
          if (originUrl.host === host) {
            isAllowed = true;
          }
        } catch {
          isAllowed = false;
        }
      }

      if (!isAllowed) {
        return NextResponse.json(
          { error: "Cross-origin request blocked" },
          { status: 403 }
        );
      }
    }
  }

  const response = NextResponse.next();

  // 3. Ensure API responses are never MIME-sniffed
  if (pathname.startsWith("/api/")) {
    response.headers.set("X-Content-Type-Options", "nosniff");
  }

  return response;
}

export const config = {
  matcher: [
    "/api/:path*",
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|logo.svg|manifest.json).*)",
  ],
};
