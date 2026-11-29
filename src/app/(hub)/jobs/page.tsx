import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { browseJobs, filtersFrom, placeFromHeaders } from "@/lib/jobs/queries";
import { createClient } from "@/lib/supabase/server";
import { JobsBrowser } from "./browser";

export const metadata: Metadata = {
  title: "Jobs — wowresume",
  description: "Open roles from companies' own job boards, Remotive and Adzuna. Apply on the original posting.",
};

// No JobPosting structured data on purpose: Remotive's terms forbid passing its jobs to Google Jobs.

type Search = Promise<{ [key: string]: string | string[] | undefined }>;

export default function JobsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex flex-1 flex-col px-4 pb-24 sm:px-8">
      <main className="mx-auto w-full max-w-3xl">
        <div className="mt-10 font-mono text-[11px] uppercase tracking-[0.25em] text-[#4ade80] sm:mt-14">Updated daily</div>
        <h1 className="mt-3 text-4xl font-bold tracking-[-0.05em] sm:text-5xl">Jobs</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#a3a3a3]">
          Open roles from companies&apos; own job boards, updated daily, ranked by how well you fit them. You apply on the original posting.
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
  const filters = filtersFrom(await searchParams);
  // The server can't see their resume (it stays in the browser), so it renders the newest-first
  // list; the browser then re-ranks it for them.
  const [initial, signedIn, h] = await Promise.all([browseJobs({ ...filters, sort: "new" }), isSignedIn(), headers()]);
  return <JobsBrowser initial={initial} initialFilters={filters} signedIn={signedIn} guess={placeFromHeaders(h)} />;
}

/** Reads the session cookie. Treated as signed in when Supabase isn't configured (local dev). */
async function isSignedIn() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return true;
  const { data } = await (await createClient()).auth.getClaims();
  return Boolean(data?.claims?.sub);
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
