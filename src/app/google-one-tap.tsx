"use client";

import Script from "next/script";
import { usePathname, useRouter } from "next/navigation";
import posthog from "posthog-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type CredentialResponse = { credential: string };
type GoogleId = {
  initialize(config: {
    client_id: string;
    callback: (response: CredentialResponse) => void;
    nonce: string;
    use_fedcm_for_prompt: boolean;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    itp_support?: boolean;
    context?: "signin" | "signup" | "use";
  }): void;
  prompt(): void;
  cancel(): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
// Pages where a sign-in popup would get in the way.
const HIDDEN_ON = ["/auth", "/privacy"];

/** Google wants the SHA-256 of the nonce; Supabase checks the token against the raw one. */
async function makeNonce() {
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return { raw, hashed };
}

/**
 * Google One Tap: the "Sign in with Google" popup in the corner for visitors who aren't signed in.
 * Signs in through Supabase with the ID token, using the same Google client as the OAuth button.
 */
export function GoogleOneTap() {
  const router = useRouter();
  const pathname = usePathname();
  const [scriptReady, setScriptReady] = useState(false);
  const shown = useRef(false);

  const hidden = HIDDEN_ON.some((p) => pathname.startsWith(p));

  const start = useCallback(async () => {
    if (!CLIENT_ID || !window.google || shown.current) return;
    let supabase;
    try {
      supabase = createClient();
    } catch {
      return; // Supabase not configured
    }
    const { data } = await supabase.auth.getSession();
    if (data.session) return;

    const nonce = await makeNonce();
    shown.current = true;
    window.google.accounts.id.initialize({
      client_id: CLIENT_ID,
      nonce: nonce.hashed,
      use_fedcm_for_prompt: true,
      cancel_on_tap_outside: false,
      itp_support: true,
      context: "signin",
      callback: async ({ credential }) => {
        const { error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: credential,
          nonce: nonce.raw,
        });
        if (error) {
          posthog.capture("one_tap_signin_failed");
          return;
        }
        posthog.capture("one_tap_signin_completed");
        // Signed in on the marketing page: straight into the hub. Anywhere else, stay put.
        if (window.location.pathname === "/") router.replace("/home");
        else router.refresh();
      },
    });
    window.google.accounts.id.prompt();
  }, [router]);

  useEffect(() => {
    if (!scriptReady) return;
    if (hidden) {
      window.google?.accounts.id.cancel();
      shown.current = false;
      return;
    }
    void start();
  }, [scriptReady, hidden, start]);

  if (!CLIENT_ID) return null;
  return (
    <Script
      src="https://accounts.google.com/gsi/client"
      strategy="afterInteractive"
      onReady={() => setScriptReady(true)}
    />
  );
}
