"use client";

import Link from "next/link";
import posthog from "posthog-js";
import { useEffect, useState } from "react";
import { ResumePreview } from "../resume/preview";
import { EMPTY_ANSWERS, ROLES, buildPlan, labelOf, type Answers } from "@/lib/onboarding";
import { normalizeResume, resumeFromOnboarding, type Resume } from "@/lib/resume/model";
import { createClient } from "@/lib/supabase/client";

function read<T>(key: string, pick: (raw: unknown) => T | null): T | null {
  try {
    return pick(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}

const answersFrom = (raw: unknown): Answers | null => {
  const a = (raw as { answers?: Partial<Answers> } | null)?.answers;
  return a && typeof a === "object" ? { ...EMPTY_ANSWERS, ...a } : null;
};

/** The five things that make a resume whole, for the progress meter. */
function sections(r: Resume) {
  const h = r.header;
  const skills = [r.skills.languages, r.skills.frameworks, r.skills.tools, r.skills.libraries].some((s) => s.trim());
  return [
    { label: "You", done: Boolean(h.name.trim() && (h.email.trim() || h.phone.trim())) },
    { label: "Education", done: r.education.length > 0 },
    { label: "Experience", done: r.experience.length > 0 },
    { label: "Projects", done: r.projects.length > 0 },
    { label: "Skills", done: skills },
  ];
}

const greeting = (h: number) => (h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening");

export function Dashboard() {
  const [answers] = useState(() => read("wowresume:onboarding", answersFrom));
  const [resume] = useState<Resume>(
    () => read("wowresume:resume", normalizeResume) ?? resumeFromOnboarding(answers),
  );
  const [first, setFirst] = useState(() => answers?.firstName.trim().split(/\s+/)[0] ?? "");
  const [now] = useState(() => new Date());

  useEffect(() => {
    posthog.capture("hub_home_viewed");
    if (first) return;
    try {
      void createClient()
        .auth.getSession()
        .then(({ data }) => {
          const m = data.session?.user.user_metadata ?? {};
          const full = String(m.full_name ?? m.name ?? "").trim();
          if (full) setFirst(full.split(/\s+/)[0]);
        });
    } catch {
      // Supabase not configured.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parts = sections(resume);
  const done = parts.filter((p) => p.done).length;
  const started = Boolean(resume.header.name.trim()) || done > 0;
  const plan = answers?.goal ? buildPlan(answers, now) : null;

  const role = answers ? labelOf(ROLES, answers.role) : "";
  const chips = [
    role && { label: role, href: `/jobs?role=${encodeURIComponent(answers!.role)}` },
    answers?.workModes.includes("remote") && { label: "Remote", href: "/jobs?mode=remote" },
    ...(answers?.stack.slice(0, 3) ?? []).map((s) => ({ label: s, href: `/jobs?q=${encodeURIComponent(s)}` })),
  ].filter(Boolean) as { label: string; href: string }[];
  const quick = chips.length ? chips : [
    { label: "Remote", href: "/jobs?mode=remote" },
    { label: "Frontend", href: "/jobs?role=frontend" },
    { label: "Backend", href: "/jobs?role=backend" },
    { label: "Machine learning", href: "/jobs?role=ml" },
  ];

  return (
    <div className="animate-step-in">
      <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#4ade80]">
        {now.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}
      </div>
      <h1 className="mt-3 text-[40px] font-bold leading-[0.95] tracking-[-0.06em] sm:text-6xl">
        {greeting(now.getHours())}
        {first ? `, ${first}` : ""}.
      </h1>

      <form action="/jobs" className="group relative mt-8">
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#555] transition-colors group-focus-within:text-[#4ade80]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5" />
        </svg>
        <input
          type="search"
          name="q"
          maxLength={80}
          placeholder="Search roles, companies, places"
          aria-label="Search jobs"
          className="h-14 w-full rounded-2xl border border-[#1f1f1f] bg-[#0f0f0f] pl-13 pr-20 text-[16px] outline-none transition placeholder:text-[#555] focus:border-[#4ade80]/50 focus:bg-[#111] focus:shadow-[0_0_0_4px_rgba(74,222,128,0.08)] sm:h-16 sm:text-[17px]"
        />
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("hub:palette"))}
          className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-lg border border-[#262626] px-2 py-1 font-mono text-[11px] text-[#666] hover:text-white sm:block"
        >
          ⌘K
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {quick.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            className="rounded-full border border-[#1f1f1f] px-3 py-1.5 text-[13px] text-[#a3a3a3] transition-colors hover:border-[#4ade80]/40 hover:text-white"
          >
            {c.label}
          </Link>
        ))}
      </div>

      <div className="mt-10 grid gap-4 lg:grid-cols-5">
        {/* Resume */}
        {/* The whole card clicks through via the stretched link below; the thumbnail has links of its own, so the card can't be an <a>. */}
        <div className="group relative flex overflow-hidden rounded-3xl border border-[#1a1a1a] bg-[#0d0d0d] transition-colors hover:border-[#2a2a2a] lg:col-span-3">
          <div className="flex flex-1 flex-col p-6">
            <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#666]">Your resume</div>
            <div className="mt-3 text-[26px] font-semibold leading-tight tracking-[-0.04em]">
              {!started ? "Start your resume" : done === parts.length ? "Ready to send" : `${done} of ${parts.length} done`}
            </div>
            <p className="mt-1.5 max-w-[34ch] text-sm leading-relaxed text-[#8a8a8a]">
              {!started
                ? "Type your GitHub username and we write your projects from your code."
                : done === parts.length
                  ? "Every section is in. Tailor it to a job, or save the PDF."
                  : `Next up: ${parts.find((p) => !p.done)?.label.toLowerCase()}.`}
            </p>
            <div className="mt-6 flex gap-1.5" aria-hidden="true">
              {parts.map((p) => (
                <span key={p.label} className={`h-1.5 flex-1 rounded-full ${p.done ? "bg-[#4ade80]" : "bg-[#1f1f1f]"}`} />
              ))}
            </div>
            <Link
              href="/resume"
              className="mt-auto inline-flex items-center gap-1.5 pt-8 text-sm font-semibold text-[#4ade80] after:absolute after:inset-0 after:z-10 after:rounded-3xl"
            >
              {started ? "Continue editing" : "Build it now"}
              <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span>
            </Link>
          </div>
          {/* A live thumbnail of the actual page. */}
          <div className="ph-no-capture relative hidden w-[200px] shrink-0 sm:block" aria-hidden="true">
            <div className="absolute -right-6 top-6 w-[210px] rotate-[4deg] transition-transform duration-500 group-hover:-translate-y-1 group-hover:rotate-[2deg]">
              <div className="pointer-events-none">
                <ResumePreview r={resume} />
              </div>
            </div>
            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0d0d0d] to-transparent" />
          </div>
        </div>

        {/* Plan */}
        <div className="flex flex-col rounded-3xl border border-[#1a1a1a] bg-[#0d0d0d] p-6 lg:col-span-2">
          <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#666]">Your plan</div>
          {plan ? (
            <>
              <div className="mt-3 text-[15px] font-medium leading-snug tracking-[-0.01em] text-[#cfcfcf]">{plan.track}</div>
              <ol className="mt-5 space-y-4">
                {plan.steps.map((s, i) => {
                  const check = i === 0 && done === parts.length;
                  return (
                    <li key={s.title} className="flex gap-3">
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] ${
                          check ? "bg-[#4ade80] text-[#0a0a0a]" : "border border-[#2a2a2a] text-[#777]"
                        }`}
                      >
                        {check ? "✓" : i + 1}
                      </span>
                      <span>
                        <span className={`block text-sm font-semibold ${check ? "text-[#666] line-through" : ""}`}>{s.title}</span>
                        <span className="mt-0.5 block text-[13px] leading-relaxed text-[#777]">{s.body}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
              {plan.interviewingBy && (
                <div className="mt-auto pt-6 text-[13px] text-[#8a8a8a]">
                  Aim: interviewing by <span className="font-semibold text-[#4ade80]">{plan.interviewingBy}</span>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mt-3 text-[22px] font-semibold leading-tight tracking-[-0.04em]">Set your target</div>
              <p className="mt-1.5 text-sm leading-relaxed text-[#8a8a8a] lg:mb-6">
                Two minutes of questions and we map out your path to an offer.
              </p>
              <Link
                href="/welcome"
                className="mt-6 inline-flex h-10 w-fit items-center rounded-full bg-[#ededed] lg:mt-auto px-5 text-sm font-semibold text-[#0a0a0a] hover:bg-white"
              >
                Build my plan
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
