import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AccountMenu } from "./account-menu";

const configured = () =>
  Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The avatar and menu in the rail, or a sign-in button for visitors browsing jobs. */
export async function Account() {
  if (!configured()) return <AccountMenu name="You" email="Local dev" avatar="" />;

  const { data } = await (await createClient()).auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) {
    return (
      <Link
        href="/signin"
        className="flex h-9 items-center justify-center whitespace-nowrap rounded-full bg-[#ededed] px-3.5 text-[13px] font-semibold text-[#0a0a0a] hover:bg-white md:h-10 md:w-10 md:px-0"
        aria-label="Sign in"
      >
        <span className="md:hidden">Sign in</span>
        <svg viewBox="0 0 24 24" className="hidden h-[18px] w-[18px] md:block" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" />
        </svg>
      </Link>
    );
  }

  const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
  const email = str(claims.email);
  const name = str(meta.full_name) || str(meta.name) || email.split("@")[0] || "You";
  const avatar = str(meta.avatar_url) || str(meta.picture);
  return <AccountMenu name={name} email={email} avatar={avatar} />;
}

export function AccountFallback() {
  return <span className="block h-9 w-9 animate-pulse rounded-full bg-[#1a1a1a] md:h-10 md:w-10" />;
}
