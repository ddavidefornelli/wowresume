import type { SupabaseClient } from "@supabase/supabase-js";
import { adzunaConfigured, fetchAdzuna, fetchAts, fetchRemotive, type Ats, type FetchedJob, type Source } from "./sources";

/**
 * Pulls every source and brings the jobs table up to date:
 *   - new postings are inserted, existing ones refreshed (first_seen_at is kept),
 *   - postings gone from a full feed (an ATS board, Remotive) are closed right away,
 *   - Adzuna is a search, not a full feed, so its postings close after 14 days unseen.
 * A failing source is recorded and skipped; it never stops the others.
 */

type Company = { id: string; name: string; ats: Ats; ats_slug: string };
export type SyncResult = { source: string; fetched: number; error?: string };

const ADZUNA_STALE_DAYS = 14;
const CONCURRENCY = 5;

async function save(db: SupabaseClient, source: Source, jobs: FetchedJob[], companyId: string | null, now: string) {
  // The same posting can appear twice in one feed; a duplicate would make the upsert fail.
  const unique = [...new Map(jobs.filter((j) => j.apply_url && j.external_id).map((j) => [j.external_id, j])).values()];
  for (let i = 0; i < unique.length; i += 500) {
    // The full description is only for the insights model; we store just the snippet.
    const rows = unique.slice(i, i + 500).map(({ description, ...j }) => {
      void description;
      return { ...j, source, company_id: companyId, last_seen_at: now, closed_at: null };
    });
    const { error } = await db.from("jobs").upsert(rows, { onConflict: "source,external_id" });
    if (error) throw new Error(`saving jobs: ${error.message}`);
  }
}

/** Closes open jobs from this feed that weren't seen at or after `seenSince`. */
async function closeMissing(db: SupabaseClient, source: Source, companyId: string | null, seenSince: string, now: string) {
  let q = db.from("jobs").update({ closed_at: now }).eq("source", source).is("closed_at", null).lt("last_seen_at", seenSince);
  q = companyId ? q.eq("company_id", companyId) : q.is("company_id", null);
  const { error } = await q;
  if (error) throw new Error(`closing jobs: ${error.message}`);
}

async function syncCompany(db: SupabaseClient, c: Company, now: string): Promise<SyncResult> {
  const label = `${c.ats}:${c.ats_slug}`;
  try {
    const jobs = await fetchAts(c.ats, c.ats_slug, c.name);
    await save(db, c.ats, jobs, c.id, now);
    await closeMissing(db, c.ats, c.id, now, now);
    await db.from("companies").update({ last_synced_at: now, last_error: null }).eq("id", c.id);
    return { source: label, fetched: jobs.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.from("companies").update({ last_error: error.slice(0, 500) }).eq("id", c.id);
    return { source: label, fetched: 0, error };
  }
}

async function syncFeed(
  db: SupabaseClient,
  source: Source,
  fetchJobs: () => Promise<FetchedJob[]>,
  seenSince: (now: string) => string,
  now: string,
): Promise<SyncResult> {
  try {
    const jobs = await fetchJobs();
    // An empty answer from a full feed is more likely an outage than zero jobs: don't close everything.
    if (jobs.length === 0) return { source, fetched: 0, error: "feed returned no jobs; nothing closed" };
    await save(db, source, jobs, null, now);
    await closeMissing(db, source, null, seenSince(now), now);
    return { source, fetched: jobs.length };
  } catch (e) {
    return { source, fetched: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function syncAllJobs(db: SupabaseClient): Promise<SyncResult[]> {
  const now = new Date().toISOString();

  const { data, error } = await db.from("companies").select("id, name, ats, ats_slug").eq("active", true);
  if (error) throw new Error(`loading companies: ${error.message}`);
  const companies = (data ?? []) as Company[];

  const results: SyncResult[] = [];
  for (let i = 0; i < companies.length; i += CONCURRENCY) {
    results.push(...(await Promise.all(companies.slice(i, i + CONCURRENCY).map((c) => syncCompany(db, c, now)))));
  }

  results.push(await syncFeed(db, "remotive", fetchRemotive, (n) => n, now));
  if (adzunaConfigured()) {
    const stale = (n: string) => new Date(Date.parse(n) - ADZUNA_STALE_DAYS * 86_400_000).toISOString();
    results.push(await syncFeed(db, "adzuna", fetchAdzuna, stale, now));
  }
  return results;
}
