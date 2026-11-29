"use client";

import posthog from "posthog-js";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * "Continue with Google" and an email magic link. Both come back through /auth/callback,
 * which sends them on to `next` (a path on this site).
 */
export function SignInOptions({ next, source }: { next: string; source: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "google" | "sending" | "sent">("idle");
  const [authError, setAuthError] = useState<string | null>(null);

  const redirectTo = () => `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  const google = async () => {
    setAuthError(null);
    setState("google");
    posthog.capture(`${source}_signin_started`, { method: "google" });
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirectTo() },
    });
    if (error) {
      setAuthError("Google sign-in isn't available right now. Use your email instead.");
      setState("idle");
    }
  };

  const magicLink = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setState("sending");
    posthog.capture(`${source}_signin_started`, { method: "email" });
    const { error } = await createClient().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo() },
    });
    if (error) {
      setAuthError("We couldn't send that email. Check the address and try again.");
      setState("idle");
    } else {
      setState("sent");
    }
  };

  return (
    <>
      {state === "sent" ? (
        <div className="mt-7 rounded-2xl border border-[#e8242c]/25 bg-[#e8242c]/[0.04] p-5">
          <div className="font-semibold">Check your email</div>
          <p className="mt-1 text-sm text-[#a3a3a3]">
            We sent a sign-in link to {email.trim()}. Open it on this device to continue.
          </p>
          <button type="button" onClick={() => setState("idle")} className="mt-3 text-sm text-[#8a8a8a] underline underline-offset-4 hover:text-white">
            Use a different email
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={google}
            disabled={state !== "idle"}
            className="mt-7 flex h-12 w-full items-center justify-center gap-3 rounded-full bg-[#ededed] text-[15px] font-semibold text-[#000000] transition-colors hover:bg-white disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
              <path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84Z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.2 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z" />
            </svg>
            {state === "google" ? "Opening Google…" : "Continue with Google"}
          </button>

          <div className="my-5 flex items-center gap-4 font-mono text-[11px] uppercase tracking-[0.2em] text-[#555]">
            <span className="h-px flex-1 bg-[#1f1f1f]" />
            or
            <span className="h-px flex-1 bg-[#1f1f1f]" />
          </div>

          <form onSubmit={magicLink} className="flex flex-col gap-2 sm:flex-row">
            <label htmlFor="signin-email" className="sr-only">Email</label>
            <input
              id="signin-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@email.com"
              className="h-12 flex-1 rounded-full border border-[#262626] bg-[#111] px-5 text-[15px] outline-none placeholder:text-[#555] focus:border-[#e8242c]/60"
            />
            <button
              type="submit"
              disabled={state !== "idle"}
              className="h-12 rounded-full border border-[#2a2a2a] px-6 text-[15px] font-medium hover:border-[#444] disabled:opacity-60"
            >
              {state === "sending" ? "Sending…" : "Email me a link"}
            </button>
          </form>
        </>
      )}

      {authError && <p className="mt-4 text-sm text-[#ff5a5f]">{authError}</p>}
    </>
  );
}
