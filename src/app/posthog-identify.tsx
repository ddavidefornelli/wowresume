"use client";

import posthog from "posthog-js";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Links PostHog events to the signed-in Supabase user (by their internal id, never their email),
 * so the same person on another device or after clearing cookies counts once for retention.
 */
export function PostHogIdentify() {
  useEffect(() => {
    if (!posthog.__loaded) return;
    let supabase;
    try {
      supabase = createClient();
    } catch {
      return; // Supabase not configured (e.g. local dev without env vars)
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id;
      if (id && posthog.get_distinct_id() !== id) posthog.identify(id);
      else if (event === "SIGNED_OUT") posthog.reset();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return null;
}
