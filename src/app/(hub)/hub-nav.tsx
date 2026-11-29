"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" className="h-[20px] w-[20px]" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const ICONS = {
  home: icon("M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"),
  resume: icon("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4"),
  jobs: icon("M9 6V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 13h18"),
  search: icon("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5"),
};

const NAV = [
  { href: "/home", label: "Home", icon: ICONS.home },
  { href: "/resume", label: "Resume", icon: ICONS.resume },
  { href: "/jobs", label: "Jobs", icon: ICONS.jobs },
] as const;

export function HubNav({ account }: { account: ReactNode }) {
  const pathname = usePathname();
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    const onOpen = () => setPalette(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("hub:palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hub:palette", onOpen);
    };
  }, []);

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(4rem+env(safe-area-inset-bottom))] items-start justify-around border-t border-[#161616] bg-[#0a0a0a]/90 px-2 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur-xl md:inset-y-0 md:left-0 md:right-auto md:h-auto md:w-[72px] md:flex-col md:items-center md:justify-start md:gap-2 md:border-r md:border-t-0 md:px-0 md:py-4 print:hidden"
      >
        <Link href="/home" aria-label="wowresume home" className="mb-5 hidden md:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={34} height={34} className="transition-transform hover:rotate-[-6deg] hover:scale-105" />
        </Link>

        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`group relative flex h-12 w-16 flex-col items-center justify-center gap-1 rounded-2xl text-[10px] font-medium transition-colors md:h-11 md:w-11 ${
                active ? "text-white md:bg-[#161616]" : "text-[#6b6b6b] hover:text-[#d4d4d4] md:hover:bg-[#121212]"
              }`}
            >
              {active && (
                <span aria-hidden="true" className="absolute -left-[14px] top-1/2 hidden h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#4ade80] md:block" />
              )}
              <span className={active ? "text-[#4ade80] md:text-white" : ""}>{item.icon}</span>
              <span className="md:hidden">{item.label}</span>
              <Tip>{item.label}</Tip>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setPalette(true)}
          aria-label="Search (⌘K)"
          className="group relative hidden h-11 w-11 items-center justify-center rounded-2xl text-[#6b6b6b] transition-colors hover:bg-[#121212] hover:text-[#d4d4d4] md:flex"
        >
          {ICONS.search}
          <Tip>
            Search <kbd className="ml-1 font-mono text-[#777]">⌘K</kbd>
          </Tip>
        </button>

        <div className="flex h-12 w-16 items-center justify-center md:mt-auto md:h-auto md:w-auto">{account}</div>
      </nav>

      {palette && <Palette onClose={() => setPalette(false)} />}
    </>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <span className="pointer-events-none absolute left-full top-1/2 ml-3 hidden -translate-x-1 -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#222] bg-[#111] px-2.5 py-1 text-xs font-medium text-[#ededed] opacity-0 shadow-lg transition group-hover:translate-x-0 group-hover:opacity-100 md:block">
      {children}
    </span>
  );
}

type Action = { id: string; label: string; hint: string; icon: ReactNode; run: () => void };

/** ⌘K: jump anywhere in the hub, or search jobs straight from the keyboard. */
function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const actions = useMemo<Action[]>(() => {
    const go = (href: string) => () => {
      onClose();
      router.push(href);
    };
    const term = q.trim();
    const list: Action[] = [];
    if (term) {
      list.push(
        { id: "q", label: `Search jobs for “${term}”`, hint: "Jobs", icon: ICONS.search, run: go(`/jobs?q=${encodeURIComponent(term)}`) },
        { id: "qr", label: `Remote jobs for “${term}”`, hint: "Jobs", icon: ICONS.search, run: go(`/jobs?q=${encodeURIComponent(term)}&remote=1`) },
      );
    }
    const pages: Action[] = [
      { id: "home", label: "Go to Home", hint: "Page", icon: ICONS.home, run: go("/home") },
      { id: "resume", label: "Edit your resume", hint: "Page", icon: ICONS.resume, run: go("/resume") },
      { id: "jobs", label: "Browse all jobs", hint: "Page", icon: ICONS.jobs, run: go("/jobs") },
      { id: "remote", label: "Browse remote jobs", hint: "Jobs", icon: ICONS.jobs, run: go("/jobs?remote=1") },
    ];
    const t = term.toLowerCase();
    return [...list, ...pages.filter((p) => !t || p.label.toLowerCase().includes(t))];
  }, [q, router, onClose]);

  const active = Math.min(sel, Math.max(0, actions.length - 1));

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 px-4 pt-[14vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="Search"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl animate-step-in overflow-hidden rounded-2xl border border-[#242424] bg-[#0f0f0f] shadow-[0_30px_100px_rgba(0,0,0,0.7)]"
      >
        <div className="flex items-center gap-3 border-b border-[#1c1c1c] px-4">
          <span className="text-[#666]">{ICONS.search}</span>
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => (s + 1) % Math.max(1, actions.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => (s - 1 + actions.length) % Math.max(1, actions.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                actions[active]?.run();
              }
            }}
            placeholder="Search jobs or jump to…"
            aria-label="Search jobs or jump to a page"
            className="h-14 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#555]"
          />
          <kbd className="rounded-md border border-[#262626] px-1.5 py-0.5 font-mono text-[10px] text-[#666]">ESC</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-1.5">
          {actions.map((a, i) => (
            <li key={a.id}>
              <button
                type="button"
                onMouseEnter={() => setSel(i)}
                onClick={a.run}
                className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] ${
                  i === active ? "bg-[#1a1a1a] text-white" : "text-[#a3a3a3]"
                }`}
              >
                <span className={i === active ? "text-[#4ade80]" : "text-[#555]"}>{a.icon}</span>
                <span className="flex-1 truncate">{a.label}</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[#555]">{a.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
