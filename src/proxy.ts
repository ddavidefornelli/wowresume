import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";
import { updateSession } from "@/lib/supabase/proxy";

/** Pages that need an account. Signed-out visitors go to /signin and come back after. */
const MEMBERS_ONLY = ["/home", "/resume"];
/** APIs behind those pages: they answer 401 instead of redirecting. */
const MEMBERS_ONLY_API = ["/api/resume"];

const under = (path: string, prefixes: string[]) =>
  prefixes.some((p) => path === p || path.startsWith(`${p}/`));

/** A redirect that keeps the refreshed session cookies updateSession set. */
function redirect(to: URL, from: NextResponse) {
  const res = NextResponse.redirect(to);
  from.cookies.getAll().forEach((c) => res.cookies.set(c));
  return res;
}

export async function proxy(request: NextRequest) {
  const { response, signedIn } = await updateSession(request);
  if (signedIn === null) return response; // Supabase not configured (local dev)

  const { pathname, search } = request.nextUrl;

  if (!signedIn && under(pathname, MEMBERS_ONLY_API)) {
    return NextResponse.json({ error: "Sign in to use this." }, { status: 401 });
  }
  if (!signedIn && under(pathname, MEMBERS_ONLY)) {
    const to = new URL("/signin", request.url);
    to.searchParams.set("for", pathname.split("/")[1]);
    to.searchParams.set("next", pathname + search);
    return redirect(to, response);
  }
  // Signed-in people live in the hub, not on the marketing page.
  if (signedIn && pathname === "/") return redirect(new URL("/home", request.url), response);
  if (signedIn && pathname === "/signin") {
    return redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url), response);
  }
  return response;
}

export const config = {
  matcher: [
    // Skip static files, images and the PostHog reverse proxy.
    "/((?!_next/static|_next/image|ingest|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
