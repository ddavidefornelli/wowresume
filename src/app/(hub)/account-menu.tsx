"use client";

import posthog from "posthog-js";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function AccountMenu({ name, email, avatar }: { name: string; email: string; avatar: string }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const signOut = async () => {
    setLeaving(true);
    try {
      await createClient().auth.signOut();
    } catch {
      // Not configured or offline: still leave the app.
    }
    posthog.reset();
    // A full load on purpose, so nothing from the session lingers in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/";
  };

  const initial = (name[0] ?? "?").toUpperCase();

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Account"
        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-[#1c1c1c] text-sm font-semibold text-[#cfcfcf] ring-1 ring-[#262626] transition hover:ring-[#e8242c]/60 md:h-10 md:w-10"
      >
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        ) : (
          initial
        )}
      </button>

      {open && (
        <div className="absolute bottom-full right-0 z-50 mb-3 w-64 animate-step-in rounded-2xl border border-[#222] bg-[#111]/95 p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.6)] backdrop-blur md:bottom-0 md:left-full md:right-auto md:mb-0 md:ml-3">
          <div className="px-3 py-2.5">
            <div className="truncate text-sm font-semibold">{name}</div>
            {email && <div className="truncate text-xs text-[#777]">{email}</div>}
          </div>
          <div className="my-1 h-px bg-[#1f1f1f]" />
          <a href="/privacy" className="flex h-9 items-center rounded-xl px-3 text-sm text-[#a3a3a3] hover:bg-[#1a1a1a] hover:text-white">
            Privacy
          </a>
          <button
            type="button"
            onClick={signOut}
            disabled={leaving}
            className="flex h-9 w-full items-center rounded-xl px-3 text-left text-sm text-[#a3a3a3] hover:bg-[#1a1a1a] hover:text-white disabled:opacity-60"
          >
            {leaving ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
