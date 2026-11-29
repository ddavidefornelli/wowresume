"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeNext } from "@/lib/safe-next";
import { SignInOptions } from "../sign-in-options";

const COPY: Record<string, { title: string; sub: string }> = {
  resume: {
    title: "Sign in to build your resume.",
    sub: "Create your free account to use the resume builder. It takes a few seconds.",
  },
  apply: {
    title: "Sign in to apply.",
    sub: "Create your free account to apply to jobs. We'll bring you right back to the listing.",
  },
};
const DEFAULT = {
  title: "Sign in to wowresume.",
  sub: "One free account for your resume, your job search, and your applications.",
};

export function SignInClient() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const copy = COPY[params.get("for") ?? ""] ?? DEFAULT;

  // Signed in some other way meanwhile (One Tap, another tab): carry on to where they were going.
  useEffect(() => {
    let supabase;
    try {
      supabase = createClient();
    } catch {
      return;
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) window.location.replace(next);
    });
    return () => data.subscription.unsubscribe();
  }, [next]);

  return (
    <>
      <div className="font-mono text-[11px] font-medium uppercase tracking-[0.25em] text-[#e8242c]">Free account</div>
      <h1 className="font-dot mt-3 text-[36px] leading-[0.95] sm:text-[48px]">{copy.title}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-[#8a8a8a] sm:text-base">{copy.sub}</p>
      <SignInOptions next={next} source="signin" />
    </>
  );
}
