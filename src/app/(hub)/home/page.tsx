import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { searchJobs } from "@/lib/jobs/queries";
import { DotArrow } from "@/components/dot-arrow";
import { DashboardClient } from "./client";

export const metadata: Metadata = {
  title: "Home — wowresume",
  robots: { index: false },
};

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-10 sm:px-8 sm:pt-14">
      <DashboardClient />
      <Suspense fallback={<RolesSkeleton />}>
        <FreshRoles />
      </Suspense>
    </main>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "1d" : days < 30 ? `${days}d` : `${Math.floor(days / 30)}mo`;
};

async function FreshRoles() {
  await connection(); // "posted 3d ago" is relative to now, so render per request
  const { jobs, total } = await searchJobs({ q: "", remote: false, page: 0 });
  const list = jobs.slice(0, 6);

  return (
    <section className="mt-14">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.25em] text-[#666]">Just posted</div>
          <h2 className="font-dot mt-2 text-[28px] leading-none">Fresh roles</h2>
        </div>
        <a href="/jobs" className="shrink-0 text-sm text-[#8a8a8a] hover:text-white">
          {total ? `All ${total.toLocaleString("en")} →` : "All jobs →"}
        </a>
      </div>

      {list.length === 0 ? (
        <p className="mt-6 rounded-2xl border border-dashed border-[#222] p-8 text-center text-sm text-[#777]">
          New roles land here every day. Check back soon.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-[#161616] overflow-hidden rounded-2xl border border-[#1a1a1a] bg-[#0d0d0d]">
          {list.map((job) => (
            <li key={job.id}>
              <a
                href={job.apply_url}
                target="_blank"
                rel="noopener"
                className="group flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-[#121212] sm:px-5"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#171717] font-mono text-xs font-semibold uppercase text-[#a3a3a3] ring-1 ring-[#222]">
                  {job.company_name.slice(0, 2)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium tracking-[-0.01em]">{job.title}</span>
                  <span className="block truncate text-[13px] text-[#777]">
                    {[job.company_name, job.location].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {job.remote && (
                  <span className="hidden rounded-full bg-[#e8242c]/10 px-2 py-0.5 text-[11px] font-medium text-[#e8242c] sm:inline">
                    Remote
                  </span>
                )}
                <span className="hidden w-12 text-right font-mono text-xs text-[#555] sm:block">{ago(job.posted_at)}</span>
                <span className="text-[#555] transition group-hover:translate-x-0.5 group-hover:text-[#e8242c]" aria-hidden="true">
                  <DotArrow size={16} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RolesSkeleton() {
  return (
    <div className="mt-14" aria-hidden="true">
      <div className="h-14 w-48 animate-pulse rounded-lg bg-[#111]" />
      <div className="mt-5 h-[380px] animate-pulse rounded-2xl border border-[#161616] bg-[#0d0d0d]" />
    </div>
  );
}
