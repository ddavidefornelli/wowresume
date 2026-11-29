"use client";

import posthog from "posthog-js";
import { useEffect, useMemo, useRef, useState } from "react";
import { DotArrow } from "@/components/dot-arrow";
import { learnLink } from "@/lib/jobs/learn";
import { buildProfile, hasSignal, type Match, type Profile } from "@/lib/jobs/match";
import { DEFAULT_FILTERS, PAGE_SIZE, filtersQuery, type JobFilters, type JobsResult, type ListedJob } from "@/lib/jobs/filters";
import { normalizeResume } from "@/lib/resume/model";

const PLACE_KEY = "wowresume:jobs-place";

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** The ranking profile, built from what this browser has: their resume and onboarding answers. */
function loadProfile(): { profile: Profile | null; relocate: boolean } {
  const resume = normalizeResume(readJson("wowresume:resume"));
  const answers = (readJson("wowresume:onboarding") as { answers?: Record<string, unknown> } | null)?.answers ?? null;
  if (!resume && !answers) return { profile: null, relocate: false };
  const profile = buildProfile(resume, answers as Parameters<typeof buildProfile>[1]);
  return { profile: hasSignal(profile) ? profile : null, relocate: answers?.relocate === true };
}

type Response = JobsResult & { place: string; guess: string };

export function JobsBrowser({
  initial, initialFilters, signedIn, guess,
}: { initial: JobsResult; initialFilters: JobFilters; signedIn: boolean; guess: string }) {
  const [filters, setFilters] = useState(initialFilters);
  const [result, setResult] = useState<JobsResult>(initial);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  const [place, setPlace] = useState("");
  const [placeDraft, setPlaceDraft] = useState("");
  const [editingPlace, setEditingPlace] = useState(false);
  const [loading, setLoading] = useState(false);
  const firstFetch = useRef(true);
  const reqId = useRef(0);
  const listTop = useRef<HTMLDivElement>(null);

  // Read the resume once, in the browser. Their own saved "near" wins over the resume and the IP guess.
  useEffect(() => {
    const { profile: p, relocate } = loadProfile();
    let saved = "";
    try {
      saved = localStorage.getItem(PLACE_KEY) ?? "";
    } catch {
      // Storage blocked.
    }
    /* eslint-disable react-hooks/set-state-in-effect -- localStorage is only readable after mount */
    setProfile(p);
    setPlace(saved || p?.place || guess);
    if (relocate && !new URLSearchParams(location.search).has("relocate")) setFilters((f) => ({ ...f, relocate: true }));
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    posthog.capture("jobs_viewed", { personalized: Boolean(p) });
  }, [guess]);

  const query = filtersQuery(filters);

  useEffect(() => {
    if (!ready) return;
    window.history.replaceState(null, "", query ? `/jobs?${query}` : "/jobs");
    // The server already rendered the plain, newest-first list; only refetch when it would differ.
    if (firstFetch.current) {
      firstFetch.current = false;
      if (!profile || filters.sort !== "match") return;
    }
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query, profile, place }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as Response;
        if (id === reqId.current) setResult(data);
      } catch {
        // Keep the last list; the next change tries again.
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, profile, place, ready]);

  const set = (patch: Partial<JobFilters>) => setFilters((f) => ({ ...f, page: 0, ...patch }));
  const goPage = (page: number) => {
    setFilters((f) => ({ ...f, page }));
    listTop.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const savePlace = () => {
    const v = placeDraft.trim().slice(0, 120);
    setPlace(v || profile?.place || guess);
    try {
      if (v) localStorage.setItem(PLACE_KEY, v);
      else localStorage.removeItem(PLACE_KEY);
    } catch {
      // Storage blocked: it holds for this visit.
    }
    setEditingPlace(false);
    posthog.capture("jobs_place_set");
  };

  const ranked = result.ranked;
  const pages = Math.ceil(result.total / PAGE_SIZE);
  const filtered =
    filters.q || filters.role || filters.level !== null || filters.region || filters.mode || filters.company || filters.posted || filters.salary || filters.visa;

  return (
    <>
      {ready && (profile ? (
        <section className="mt-8 rounded-2xl border border-[#e8242c]/20 bg-[#e8242c]/[0.04] p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[15px] font-medium">Picked for you</p>
              <p className="mt-0.5 text-sm leading-relaxed text-[#9a9a9a]">
                Ranked by how likely you are to get hired: your resume first, then what you&apos;re aiming for.
              </p>
            </div>
            <button
              type="button"
              aria-pressed={filters.relocate}
              onClick={() => {
                set({ relocate: !filters.relocate });
                posthog.capture("jobs_relocate_toggled", { on: !filters.relocate });
              }}
              className={`shrink-0 self-start rounded-full border px-4 py-2 text-sm font-medium transition-colors sm:self-center ${
                filters.relocate
                  ? "border-[#e8242c] bg-[#e8242c] text-white"
                  : "border-[#333] text-[#cfcfcf] hover:border-[#e8242c]/60"
              }`}
            >
              {filters.relocate ? "✓ Willing to relocate" : "Willing to relocate"}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#8a8a8a]">
            {editingPlace ? (
              <form
                className="flex w-full items-center gap-2 sm:w-auto"
                onSubmit={(e) => {
                  e.preventDefault();
                  savePlace();
                }}
              >
                <input
                  autoFocus
                  value={placeDraft}
                  onChange={(e) => setPlaceDraft(e.target.value)}
                  placeholder="City, country"
                  aria-label="Where you are"
                  maxLength={120}
                  className="h-9 min-w-0 flex-1 rounded-full border border-[#333] bg-[#111] px-4 text-sm text-[#ededed] outline-none focus:border-[#e8242c]/60 sm:w-64"
                />
                <button type="submit" className="h-9 rounded-full bg-[#ededed] px-4 text-sm font-medium text-[#000000] hover:bg-white">
                  Save
                </button>
              </form>
            ) : filters.relocate ? (
              <span>Showing the best roles anywhere. Your location doesn&apos;t count.</span>
            ) : (
              <>
                <span>
                  {place ? (
                    <>
                      Roles near <span className="text-[#ededed]">{place}</span> rank higher
                      {!profile.place && place === guess && " (guessed from your connection)"}.
                    </>
                  ) : (
                    "Tell us where you are to see roles near you first."
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPlaceDraft(place);
                    setEditingPlace(true);
                  }}
                  className="text-[#e8242c] underline-offset-2 hover:underline"
                >
                  {place ? "Change" : "Set location"}
                </button>
              </>
            )}
          </div>
        </section>
      ) : (
        <a
          href="/resume"
          className="mt-8 flex items-center justify-between gap-4 rounded-2xl border border-[#262626] bg-[#0f0f0f] p-4 text-sm hover:border-[#e8242c]/50 sm:p-5"
        >
          <span>
            <span className="block text-[15px] font-medium text-[#ededed]">See the jobs you&apos;re most likely to get</span>
            <span className="mt-0.5 block text-[#8a8a8a]">Add your resume and we rank every role by how well you fit it.</span>
          </span>
          <span className="text-[#e8242c]" aria-hidden="true">→</span>
        </a>
      ))}

      <Filters filters={filters} facets={result.facets} set={set} personalized={Boolean(profile)} />

      <div ref={listTop} className="mt-6 flex scroll-mt-6 items-center justify-between gap-3 text-sm text-[#8a8a8a]">
        <p aria-live="polite">
          {result.total === 0 ? "No open jobs match." : `${result.total.toLocaleString("en")} open ${result.total === 1 ? "job" : "jobs"}`}
          {ranked && result.total > 0 && ", best fit first"}
          {loading && <span className="ml-2 text-[#555]">updating…</span>}
        </p>
        {filtered ? (
          <button type="button" onClick={() => setFilters({ ...DEFAULT_FILTERS, sort: filters.sort, relocate: filters.relocate })} className="hover:text-[#ededed]">
            Clear filters
          </button>
        ) : null}
      </div>

      <ul className={`mt-4 space-y-3 transition-opacity ${loading ? "opacity-60" : ""}`}>
        {result.jobs.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            // Browsing is open to everyone; applying takes an account. Sign-in brings them back to this listing.
            applyHref={signedIn ? job.apply_url : `/signin?for=apply&next=${encodeURIComponent(`/jobs${query ? `?${query}` : ""}#job-${job.id}`)}`}
          />
        ))}
      </ul>

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-between text-sm" aria-label="Pages">
          {filters.page > 0 ? (
            <button type="button" onClick={() => goPage(filters.page - 1)} className="rounded-full border border-[#262626] px-4 py-2 hover:border-[#444]">
              ← Previous
            </button>
          ) : (
            <span />
          )}
          <span className="text-[#666]">
            Page {filters.page + 1} of {pages}
          </span>
          {filters.page + 1 < pages ? (
            <button type="button" onClick={() => goPage(filters.page + 1)} className="rounded-full border border-[#262626] px-4 py-2 hover:border-[#444]">
              Next →
            </button>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}

// ── Filters ──────────────────────────────────────────────────────────────────

// Every control fills an equal grid cell, so a long selected option doesn't widen its box and
// push the row out of line. A red border means a filter is on; keyboard focus gets a ring instead.
const controlCls =
  "h-10 w-full min-w-0 rounded-full border border-[#262626] bg-[#111] text-sm text-[#cfcfcf] outline-none hover:border-[#3a3a3a] focus-visible:ring-2 focus-visible:ring-[#e8242c]/40 data-[on=true]:border-[#e8242c]/50 data-[on=true]:text-[#ededed]";
const selectCls = `${controlCls} truncate pl-4 pr-8`;
const checkCls = `${controlCls} flex cursor-pointer items-center gap-2 px-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#e8242c]/40`;

function Filters({
  filters, facets, set, personalized,
}: { filters: JobFilters; facets: JobsResult["facets"]; set: (p: Partial<JobFilters>) => void; personalized: boolean }) {
  const [q, setQ] = useState(filters.q);
  // Typing updates the search after a short pause, not on every key.
  useEffect(() => {
    const t = setTimeout(() => q !== filters.q && set({ q }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- "Clear filters" resets the box
  useEffect(() => setQ(filters.q), [filters.q]);

  const companies = useMemo(() => facets.company.slice(0, 200), [facets.company]);

  const pick = (
    label: string, value: string, options: { value: string; label: string; count?: number }[], onChange: (v: string) => void,
  ) => (
    <select aria-label={label} value={value} data-on={value !== ""} onChange={(e) => onChange(e.target.value)} className={selectCls}>
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
          {o.count !== undefined ? ` (${o.count.toLocaleString("en")})` : ""}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mt-6 space-y-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); set({ q }); }}>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Title, company, skill or city"
          aria-label="Search jobs"
          maxLength={80}
          className="h-12 w-full flex-1 rounded-full border border-[#262626] bg-[#111] px-5 text-[15px] outline-none placeholder:text-[#666] focus:border-[#e8242c]/60"
        />
        {personalized && (
          <div role="radiogroup" aria-label="Sort" className="hidden h-12 shrink-0 items-center rounded-full border border-[#262626] bg-[#111] p-1 sm:flex">
            {(["match", "new"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={filters.sort === s}
                onClick={() => set({ sort: s })}
                className={`h-full rounded-full px-4 text-sm ${filters.sort === s ? "bg-[#ededed] font-medium text-[#000000]" : "text-[#9a9a9a] hover:text-[#ededed]"}`}
              >
                {s === "match" ? "Best fit" : "Newest"}
              </button>
            ))}
          </div>
        )}
      </form>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {personalized && (
          <select
            aria-label="Sort"
            value={filters.sort}
            onChange={(e) => set({ sort: e.target.value as JobFilters["sort"] })}
            className={`${selectCls} col-span-2 sm:hidden`}
          >
            <option value="match">Best fit</option>
            <option value="new">Newest</option>
          </select>
        )}
        {pick("Any role", filters.role, facets.role, (v) => set({ role: v as JobFilters["role"] }))}
        {pick("Any level", filters.level === null ? "" : String(filters.level), facets.level, (v) =>
          set({ level: v === "" ? null : (Number(v) as JobFilters["level"]) }),
        )}
        {pick("Anywhere", filters.region, facets.region, (v) => set({ region: v as JobFilters["region"] }))}
        {pick("Any work mode", filters.mode, facets.mode, (v) => set({ mode: v as JobFilters["mode"] }))}
        {pick("Any company", filters.company, companies, (v) => set({ company: v }))}
        {pick(
          "Any time",
          filters.posted ? String(filters.posted) : "",
          [
            { value: "1", label: "Past 24 hours" },
            { value: "7", label: "Past week" },
            { value: "30", label: "Past month" },
          ],
          (v) => set({ posted: (Number(v) || 0) as JobFilters["posted"] }),
        )}
        <label data-on={filters.salary} className={checkCls}>
          <input type="checkbox" checked={filters.salary} onChange={(e) => set({ salary: e.target.checked })} className="h-4 w-4 shrink-0 accent-[#e8242c] focus-visible:outline-none" />
          Shows pay
        </label>
        <label data-on={filters.visa} className={checkCls}>
          <input type="checkbox" checked={filters.visa} onChange={(e) => set({ visa: e.target.checked })} className="h-4 w-4 shrink-0 accent-[#e8242c] focus-visible:outline-none" />
          Sponsors visas
        </label>
      </div>
    </div>
  );
}

// ── Cards ────────────────────────────────────────────────────────────────────

const SOURCE_LABEL: Record<ListedJob["source"], string> = {
  greenhouse: "Company careers page",
  lever: "Company careers page",
  ashby: "Company careers page",
  remotive: "via Remotive",
  adzuna: "Jobs by Adzuna",
};

const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function fitLabel(score: number) {
  if (score >= 78) return { text: "Strong fit", ring: "#e8242c", cls: "text-[#e8242c]" };
  if (score >= 60) return { text: "Good fit", ring: "#ffffff", cls: "text-white" };
  if (score >= 45) return { text: "Worth a look", ring: "#a3a3a3", cls: "text-[#bdbdbd]" };
  return { text: "Long shot", ring: "#525252", cls: "text-[#8a8a8a]" };
}

/** The hireability number in a small ring, filled to the score. */
function ScoreRing({ score }: { score: number }) {
  const fit = fitLabel(score);
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <span className="flex items-center gap-2.5" title="Hireability: how likely you are to get this job, from your resume and goals">
      <span className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center">
        <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" aria-hidden="true">
          <circle cx="20" cy="20" r={r} fill="none" stroke="#1f1f1f" strokeWidth="3" />
          <circle cx="20" cy="20" r={r} fill="none" stroke={fit.ring} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} />
        </svg>
        <span className="font-mono text-[13px] font-semibold tabular-nums">{score}</span>
      </span>
      <span className="leading-tight">
        <span className={`block text-xs font-medium ${fit.cls}`}>{fit.text}</span>
        <span className="block text-[11px] text-[#666]">Hireability</span>
      </span>
    </span>
  );
}

const PARTS: [keyof Match["parts"], string][] = [
  ["role", "Role"],
  ["level", "Level"],
  ["skills", "Skills"],
  ["place", "Location"],
];

function Breakdown({ job }: { job: ListedJob }) {
  const m = job.match!;
  const missing = m.missing.slice(0, 6);
  return (
    <div className="mt-3 space-y-4 rounded-xl border border-[#1a1a1a] bg-[#0b0b0b] p-4 text-sm">
      <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {PARTS.map(([k, label]) => (
          <div key={k}>
            <div className="flex justify-between text-xs text-[#8a8a8a]">
              <span>{label}</span>
              <span className="font-mono tabular-nums">{m.parts[k]}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#1c1c1c]">
              <div className="h-full rounded-full bg-white" style={{ width: `${m.parts[k]}%`, opacity: 0.35 + m.parts[k] / 160 }} />
            </div>
          </div>
        ))}
      </div>

      {m.have.length > 0 && (
        <div>
          <p className="text-xs uppercase tracking-[0.15em] text-[#666]">You have</p>
          <p className="mt-1.5 flex flex-wrap gap-1.5">
            {m.have.map((s) => (
              <span key={s} className="rounded-full bg-[#e8242c]/10 px-2 py-0.5 text-xs text-[#e8242c]">
                ✓ {s}
              </span>
            ))}
          </p>
        </div>
      )}

      {missing.length > 0 ? (
        <div>
          <p className="text-xs uppercase tracking-[0.15em] text-[#666]">To learn</p>
          <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
            {missing.map((s) => {
              const l = learnLink(s);
              return (
                <li key={s} className="flex min-w-0 items-baseline gap-2">
                  <span className="shrink-0 font-medium text-[#ededed]">{s}</span>
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener"
                    onClick={() => posthog.capture("job_learn_clicked", { skill: s })}
                    className="truncate text-xs text-[#e8242c] hover:underline"
                  >
                    {l.label} <DotArrow size={10} />
                  </a>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-[#666]">
            Already know one? Add it to your{" "}
            <a href="/resume" className="text-[#a3a3a3] underline-offset-2 hover:underline">
              resume
            </a>{" "}
            so it counts.
          </p>
        </div>
      ) : m.have.length > 0 ? (
        <p className="text-xs text-[#ff6b70]">Your resume covers every skill this posting asks for.</p>
      ) : null}

      {m.bonus.length > 0 && (
        <p className="text-xs text-[#8a8a8a]">
          <span className="text-[#666]">Nice to have:</span> {m.bonus.join(", ")}
        </p>
      )}
      {job.insight && job.insight.requirements.length > 0 && (
        <p className="text-xs text-[#8a8a8a]">
          <span className="text-[#666]">Also asks for:</span> {job.insight.requirements.join(" · ")}
        </p>
      )}
      {!job.insight && <p className="text-xs text-[#555]">We haven&apos;t read this posting in full yet, so this is based on its title.</p>}
    </div>
  );
}

export function JobCard({ job, applyHref }: { job: ListedJob; applyHref: string }) {
  const [open, setOpen] = useState(false);
  const external = applyHref === job.apply_url;
  const linkProps = external ? { href: applyHref, target: "_blank", rel: "noopener" } : { href: applyHref };
  const meta = [job.location, job.employment_type, job.salary].filter(Boolean) as string[];
  const onApply = () => posthog.capture("job_apply_clicked", { source: job.source, score: job.match?.score ?? null });
  const visa = job.insight?.visa;
  return (
    <li id={`job-${job.id}`} className="scroll-mt-6 rounded-2xl border border-[#1f1f1f] bg-[#0f0f0f] p-5 transition-colors hover:border-[#2e2e2e]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-[#a3a3a3]">{job.company_name}</p>
          <h2 className="mt-0.5 text-lg font-semibold leading-snug tracking-[-0.02em]">{job.title}</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#8a8a8a]">
            {job.mode !== "onsite" && (
              <span className="rounded-full bg-[#e8242c]/10 px-2 py-0.5 text-xs font-medium text-[#e8242c]">
                {job.mode === "remote" ? "Remote" : "Hybrid"}
              </span>
            )}
            {visa === "yes" && <span className="rounded-full bg-[#60a5fa]/10 px-2 py-0.5 text-xs font-medium text-[#93c5fd]">Sponsors visas</span>}
            {meta.map((m, i) => (
              <span key={i} className="break-words">
                {m}
              </span>
            ))}
          </p>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-3">
          {job.match && <ScoreRing score={job.match.score} />}
          <a {...linkProps} onClick={onApply} className="rounded-full bg-[#ededed] px-4 py-2 text-sm font-medium text-[#000000] hover:bg-white">
            {external ? <>Apply <DotArrow size={11} /></> : "Apply"}
          </a>
        </div>
      </div>

      {job.insight?.summary ? (
        <p className="mt-3 text-sm leading-relaxed text-[#cfcfcf]">{job.insight.summary}</p>
      ) : (
        job.snippet && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-[#a3a3a3]">{job.snippet}</p>
      )}

      {job.match && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            {job.match.reasons.map((r) => (
              <span
                key={r}
                className={`rounded-full border px-2 py-0.5 ${
                  r.startsWith("Asks") || r.startsWith("No visa") ? "border-[#facc15]/25 text-[#facc15]/90" : "border-[#262626] text-[#a3a3a3]"
                }`}
              >
                {r}
              </span>
            ))}
            {job.match.missing.length > 0 && (
              <span className="rounded-full border border-[#f97316]/25 px-2 py-0.5 text-[#fdba74]">
                {job.match.missing.length} {job.match.missing.length === 1 ? "skill" : "skills"} to learn
              </span>
            )}
            <button
              type="button"
              aria-expanded={open}
              onClick={() => {
                setOpen(!open);
                if (!open) posthog.capture("job_breakdown_opened", { score: job.match?.score });
              }}
              className="ml-auto text-[#8a8a8a] hover:text-[#ededed]"
            >
              {open ? "Hide" : "Why this score"} {open ? "▴" : "▾"}
            </button>
          </div>
          {open && <Breakdown job={job} />}
        </>
      )}

      <p className="mt-3 text-xs text-[#666]">
        {job.posted_at ? `Posted ${dateFmt.format(new Date(job.posted_at))} · ` : ""}
        <a {...linkProps} onClick={onApply} className="hover:text-[#ededed]">
          {SOURCE_LABEL[job.source]}
        </a>
      </p>
    </li>
  );
}
