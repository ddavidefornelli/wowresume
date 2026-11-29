import { cacheLife, cacheTag } from "next/cache";
import { adminClient } from "./db";
import type { Source } from "./sources";

export type JobRow = {
  id: string;
  source: Source;
  company_name: string;
  title: string;
  location: string | null;
  remote: boolean;
  employment_type: string | null;
  department: string | null;
  salary: string | null;
  tags: string[];
  snippet: string | null;
  apply_url: string;
  posted_at: string | null;
};

export type JobFilters = { q: string; remote: boolean; page: number };
export const PAGE_SIZE = 30;

/** Keeps only characters that are safe inside a PostgREST `or=(…ilike…)` filter. */
const safeTerm = (q: string) => q.replace(/[^\p{L}\p{N} +#.\-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);

/** Open jobs, newest first. Cached for an hour; the sync cron revalidates the "jobs" tag. */
export async function searchJobs({ q, remote, page }: JobFilters): Promise<{ jobs: JobRow[]; total: number }> {
  "use cache";
  cacheLife("hours");
  cacheTag("jobs");

  const db = adminClient();
  if (!db) return { jobs: [], total: 0 };

  let query = db
    .from("jobs")
    .select(
      "id, source, company_name, title, location, remote, employment_type, department, salary, tags, snippet, apply_url, posted_at",
      { count: "exact" },
    )
    .is("closed_at", null)
    .order("posted_at", { ascending: false, nullsFirst: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

  const term = safeTerm(q);
  if (term) query = query.or(`title.ilike.%${term}%,company_name.ilike.%${term}%,location.ilike.%${term}%`);
  if (remote) query = query.eq("remote", true);

  const { data, count, error } = await query;
  if (error) {
    console.error("searchJobs:", error.message);
    return { jobs: [], total: 0 };
  }
  return { jobs: (data ?? []) as JobRow[], total: count ?? 0 };
}
