import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PAGE_SIZE, searchJobs, type JobFilters, type JobRow } from "@/lib/jobs/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Jobs — wowresume",
  description: "Open roles from companies' own job boards, Remotive and Adzuna. Apply on the original posting.",
};

// No JobPosting structured data on purpose: Remotive's terms forbid passing its jobs to Google Jobs.

type Search = Promise<{ [key: string]: string | string[] | undefined }>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function JobsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex flex-1 flex-col bg-[#0a0a0a] px-4 pb-24 text-[#ededed]">
      <header className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 font-bold tracking-[-0.05em]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={28} height={28} />
          wowresume
        </Link>
        <Link href="/resume" className="text-sm text-[#a3a3a3] hover:text-[#ededed]">
          Build your resume
        </Link>
      </header>

      <main className="mx-auto w-full max-w-3xl">
        <h1 className="mt-10 text-4xl font-bold tracking-[-0.05em] sm:text-5xl">Jobs</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#a3a3a3]">
          Open roles from companies&apos; own job boards, updated daily. You apply on the original posting.
        </p>

        <Suspense fallback={<ListSkeleton />}>
          <JobsResults searchParams={searchParams} />
        </Suspense>

        <p className="mt-12 border-t border-[#1a1a1a] pt-6 text-sm leading-relaxed text-[#666]">
          Listings come from public Greenhouse, Lever and Ashby job boards, from{" "}
          <a href="https://remotive.com" className="underline hover:text-[#ededed]" target="_blank" rel="noopener">
            Remotive
          </a>
          , and{" "}
          <a href="https://www.adzuna.com" className="underline hover:text-[#ededed]" target="_blank" rel="noopener">
            Jobs by Adzuna
          </a>
          . We show a short excerpt and link to the original posting. Companies can ask us to remove a listing
          at privacy@wowresume.app.
        </p>
      </main>
    </div>
  );
}

async function JobsResults({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const filters: JobFilters = {
    q: one(sp.q).slice(0, 80),
    remote: one(sp.remote) === "1",
    page: Math.max(0, Math.min(100, Number.parseInt(one(sp.page), 10) || 0)),
  };
  const [{ jobs, total }, signedIn] = await Promise.all([searchJobs(filters), isSignedIn()]);
  const pages = Math.ceil(total / PAGE_SIZE);

  const href = (page: number) => {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.remote) p.set("remote", "1");
    if (page) p.set("page", String(page));
    const s = p.toString();
    return s ? `/jobs?${s}` : "/jobs";
  };

  return (
    <>
      <form action="/jobs" className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder="Role, company or location"
          aria-label="Search jobs"
          maxLength={80}
          className="h-12 flex-1 rounded-full border border-[#262626] bg-[#111] px-5 text-[15px] outline-none placeholder:text-[#666] focus:border-[#4ade80]/60"
        />
        <label className="flex h-12 items-center gap-2 px-1 text-[15px] text-[#cfcfcf]">
          <input type="checkbox" name="remote" value="1" defaultChecked={filters.remote} className="h-4 w-4 accent-[#4ade80]" />
          Remote only
        </label>
        <button
          type="submit"
          className="h-12 rounded-full bg-[#ededed] px-6 text-[15px] font-medium text-[#0a0a0a] hover:bg-white"
        >
          Search
        </button>
      </form>

      <p className="mt-6 text-sm text-[#8a8a8a]">
        {total === 0 ? "No open jobs match." : `${total.toLocaleString("en")} open ${total === 1 ? "job" : "jobs"}`}
      </p>

      <ul className="mt-4 space-y-3">
        {jobs.map((job) => (
          <JobCard
            key={job.id}
            job={job}
            // Browsing is open to everyone; applying takes an account. Sign-in brings them back to this listing.
            applyHref={
              signedIn
                ? job.apply_url
                : `/signin?for=apply&next=${encodeURIComponent(`${href(filters.page)}#job-${job.id}`)}`
            }
          />
        ))}
      </ul>

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-between text-sm" aria-label="Pages">
          {filters.page > 0 ? (
            <Link href={href(filters.page - 1)} className="rounded-full border border-[#262626] px-4 py-2 hover:border-[#444]">
              ← Newer
            </Link>
          ) : (
            <span />
          )}
          <span className="text-[#666]">
            Page {filters.page + 1} of {pages}
          </span>
          {filters.page + 1 < pages ? (
            <Link href={href(filters.page + 1)} className="rounded-full border border-[#262626] px-4 py-2 hover:border-[#444]">
              Older →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}

const SOURCE_LABEL: Record<JobRow["source"], string> = {
  greenhouse: "Company careers page",
  lever: "Company careers page",
  ashby: "Company careers page",
  remotive: "via Remotive",
  adzuna: "Jobs by Adzuna",
};

const dateFmt = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** Reads the session cookie. Treated as signed in when Supabase isn't configured (local dev). */
async function isSignedIn() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return true;
  const { data } = await (await createClient()).auth.getClaims();
  return Boolean(data?.claims?.sub);
}

function JobCard({ job, applyHref }: { job: JobRow; applyHref: string }) {
  const external = applyHref === job.apply_url;
  const linkProps = external ? { href: applyHref, target: "_blank", rel: "noopener" } : { href: applyHref };
  const meta = [job.location, job.employment_type, job.salary].filter(Boolean) as string[];
  return (
    <li id={`job-${job.id}`} className="scroll-mt-6 rounded-2xl border border-[#1f1f1f] bg-[#0f0f0f] p-5 transition-colors hover:border-[#2e2e2e]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-[#a3a3a3]">{job.company_name}</p>
          <h2 className="mt-0.5 text-lg font-semibold leading-snug tracking-[-0.02em]">{job.title}</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#8a8a8a]">
            {job.remote && (
              <span className="rounded-full bg-[#4ade80]/10 px-2 py-0.5 text-xs font-medium text-[#4ade80]">Remote</span>
            )}
            {meta.map((m, i) => (
              <span key={i} className="break-words">
                {m}
              </span>
            ))}
          </p>
        </div>
        <a
          {...linkProps}
          className="shrink-0 self-start rounded-full bg-[#ededed] px-4 py-2 text-sm font-medium text-[#0a0a0a] hover:bg-white"
        >
          {external ? "Apply ↗" : "Apply"}
        </a>
      </div>
      {job.snippet && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-[#a3a3a3]">{job.snippet}</p>}
      <p className="mt-3 text-xs text-[#666]">
        {job.posted_at ? `Posted ${dateFmt.format(new Date(job.posted_at))} · ` : ""}
        <a {...linkProps} className="hover:text-[#ededed]">
          {SOURCE_LABEL[job.source]}
        </a>
      </p>
    </li>
  );
}

function ListSkeleton() {
  return (
    <ul className="mt-[7.5rem] space-y-3" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <li key={i} className="h-36 animate-pulse rounded-2xl border border-[#1a1a1a] bg-[#0f0f0f]" />
      ))}
    </ul>
  );
}
