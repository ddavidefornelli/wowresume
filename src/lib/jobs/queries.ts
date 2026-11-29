import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { LEVEL_LABEL, MODE_LABEL, REGION_LABEL, ROLE_LABEL, levelOf, modeOf, regionsOf, roleOf, type Region, type Role, type WorkMode } from "./classify";
import { adminClient } from "./db";
import { DEFAULT_FILTERS, PAGE_SIZE, type Facets, type JobFilters, type JobRow, type JobsResult, type ListedJob } from "./filters";
import { hasSignal, parsePlace, scoreJob, type JobInsight, type Match, type Profile, type ScorableJob } from "./match";

export * from "./filters";

// ── The pool ─────────────────────────────────────────────────────────────────

/** What filtering and ranking need. Display-only fields (source, apply_url, snippet) come with the page. */
type PoolRow = Omit<JobRow, "snippet" | "source" | "apply_url">;
type PoolJob = Omit<ListedJob, "snippet" | "match" | "insight" | "source" | "apply_url"> & {
  regions: Region[];
  haystack: string;
  insight: JobInsight | null;
};

const ROW = "id, company_name, title, location, remote, employment_type, department, salary, tags, posted_at";
const INSIGHT = "job_insights(role, level, min_years, required_skills, nice_skills, visa)";

/** PostgREST returns a one-to-one embed as an object, or as an array on older schemas. */
const embedded = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

type RawJob = PoolRow & { job_insights?: JobInsight | JobInsight[] | null };

/**
 * The pool is split into 16 buckets by the first hex digit of the job's id. Buckets don't shift
 * when jobs are added or closed (unlike offset pages), so each one can be fetched and cached on
 * its own, all at once, and each stays far below the remote cache's per-item size limit.
 */
const BUCKETS = Array.from({ length: 16 }, (_, i) => i.toString(16));
const bucketStart = (hex: string) => `${hex}0000000-0000-0000-0000-000000000000`;

/**
 * One bucket of open jobs, in Vercel's shared runtime cache so a cold server instance reads it in
 * one quick lookup instead of querying the database. Revalidated with the "jobs" tag by the crons.
 */
async function loadBucket(i: number): Promise<RawJob[]> {
  "use cache: remote";
  cacheLife("hours");
  cacheTag("jobs");

  const db = adminClient();
  if (!db) return [];

  const rows: RawJob[] = [];
  // Before the job_insights migration is applied the embed fails; fall back to plain rows.
  let select = `${ROW}, ${INSIGHT}`;
  // PostgREST answers at most 1000 rows a request; a bucket only needs more past ~16k open jobs.
  for (let from = 0; from < 20_000; from += 1000) {
    let q = db.from("jobs").select(select).is("closed_at", null).gte("id", bucketStart(BUCKETS[i]));
    if (i < BUCKETS.length - 1) q = q.lt("id", bucketStart(BUCKETS[i + 1]));
    const { data, error } = await q.order("id").range(from, from + 999);
    if (error && select !== ROW && from === 0) {
      console.warn("loadBucket: reading without insights (apply the job_insights migration):", error.message);
      select = ROW;
      from -= 1000;
      continue;
    }
    if (error) {
      // Throwing keeps a failed read out of the cache.
      throw new Error(`loadBucket ${i}: ${error.message}`);
    }
    rows.push(...((data ?? []) as unknown as RawJob[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

const byNewest = (a: RawJob, b: RawJob) =>
  (b.posted_at ? Date.parse(b.posted_at) : -Infinity) - (a.posted_at ? Date.parse(a.posted_at) : -Infinity) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Every open job, newest first, with role, level, region and work mode read from it. The raw
 * buckets live in the shared cache; this classified copy is kept in each instance's memory.
 * A few thousand rows is small enough to filter and rank in memory, which lets the ranking use
 * the whole set.
 */
async function loadPool(): Promise<PoolJob[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("jobs");

  const settled = await Promise.allSettled(BUCKETS.map((_, i) => loadBucket(i)));
  const seen = new Set<string>();
  const rows: RawJob[] = [];
  for (const s of settled) {
    if (s.status === "rejected") {
      console.error("loadPool:", s.reason instanceof Error ? s.reason.message : s.reason);
      continue;
    }
    for (const r of s.value) if (!seen.has(r.id) && seen.add(r.id)) rows.push(r);
  }
  rows.sort(byNewest);

  return rows.map(({ job_insights, ...r }) => {
    const mode = modeOf(r);
    const insight = embedded(job_insights);
    return {
      ...r,
      insight,
      tags: r.tags ?? [],
      // What the model read from the posting wins over what the title alone suggests, so the
      // filters, their counts and the card all agree on a job's role and level.
      role: insight?.role ?? roleOf(r.title, r.department),
      level: insight?.level ?? levelOf(r.title, r.employment_type),
      mode,
      regions: regionsOf(r.location, mode === "remote"),
      haystack: [r.title, r.company_name, r.location, r.department, ...(r.tags ?? []), ...(insight?.required_skills ?? [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase(),
    };
  });
}

type Details = Pick<JobRow, "source" | "apply_url" | "snippet"> & { insight: ListedJob["insight"] };

/** Source, apply link, snippet and insight summary for one page of results. */
async function loadDetails(ids: string[]): Promise<Map<string, Details>> {
  const db = adminClient();
  if (!db || !ids.length) return new Map();
  type Row = Pick<JobRow, "id" | "source" | "apply_url" | "snippet"> & {
    job_insights?: ListedJob["insight"] | ListedJob["insight"][];
  };
  const base = "id, source, apply_url, snippet";
  let res: { data: unknown[] | null; error: { message: string } | null } = await db
    .from("jobs")
    .select(`${base}, job_insights(summary, requirements, visa)`)
    .in("id", ids);
  if (res.error) res = await db.from("jobs").select(base).in("id", ids);
  if (res.error) console.error("loadDetails:", res.error.message);
  return new Map(
    ((res.data ?? []) as unknown as Row[]).map((r) => [
      r.id,
      { source: r.source, apply_url: r.apply_url, snippet: r.snippet, insight: embedded(r.job_insights ?? null) },
    ]),
  );
}

// ── Filtering, facets and ranking ────────────────────────────────────────────

type Key = "role" | "level" | "region" | "mode" | "company";

function passes(j: PoolJob, f: JobFilters, words: string[], since: number, skip?: Key): boolean {
  if (words.length && !words.every((w) => j.haystack.includes(w))) return false;
  if (f.posted && (!j.posted_at || Date.parse(j.posted_at) < since)) return false;
  if (f.salary && !j.salary) return false;
  if (f.visa && j.insight?.visa !== "yes") return false;
  if (skip !== "role" && f.role && j.role !== f.role) return false;
  if (skip !== "level" && f.level !== null && j.level !== f.level) return false;
  if (skip !== "region" && f.region && !j.regions.includes(f.region)) return false;
  if (skip !== "mode" && f.mode && j.mode !== f.mode) return false;
  if (skip !== "company" && f.company && j.company_name !== f.company) return false;
  return true;
}

function facetsFor(pool: PoolJob[], f: JobFilters, words: string[], since: number): Facets {
  const count = (key: Key, values: (j: PoolJob) => string[]) => {
    const m = new Map<string, number>();
    for (const j of pool) if (passes(j, f, words, since, key)) for (const v of values(j)) m.set(v, (m.get(v) ?? 0) + 1);
    return m;
  };
  const list = (m: Map<string, number>, label: (v: string) => string, order?: string[]) =>
    [...m]
      .map(([value, n]) => ({ value, label: label(value), count: n }))
      .sort((a, b) => (order ? order.indexOf(a.value) - order.indexOf(b.value) : b.count - a.count || a.label.localeCompare(b.label)));

  return {
    role: list(count("role", (j) => [j.role]), (v) => ROLE_LABEL[v as Role], Object.keys(ROLE_LABEL)),
    level: list(count("level", (j) => (j.level === null ? [] : [String(j.level)])), (v) => LEVEL_LABEL[Number(v)], ["0", "1", "2", "3", "4"]),
    region: list(count("region", (j) => j.regions), (v) => REGION_LABEL[v as Region], Object.keys(REGION_LABEL)),
    mode: list(count("mode", (j) => [j.mode]), (v) => MODE_LABEL[v as WorkMode], ["remote", "hybrid", "onsite"]),
    company: list(count("company", (j) => [j.company_name]), (v) => v),
  };
}

/**
 * Filters the pool and, when there's a profile and the sort is "match", ranks it for them.
 * `place` is where they are (from their resume, onboarding, or a guess from their IP).
 */
export async function browseJobs(f: JobFilters, profile: Profile | null = null, place = ""): Promise<JobsResult> {
  const pool = await loadPool();
  await connection(); // "posted in the last day" and freshness depend on the time of the request
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  const now = Date.now();
  const since = now - f.posted * 86_400_000;

  const hits = pool.filter((j) => passes(j, f, words, since));
  const ranked = f.sort === "match" && !!profile && hasSignal(profile);

  let ordered: (PoolJob & { match?: Match })[] = hits;
  if (ranked) {
    const opts = { place: parsePlace(place || profile.place), relocate: f.relocate, now };
    ordered = hits
      .map((j) => ({ ...j, match: scoreJob(j as ScorableJob, profile, opts) }))
      .sort((a, b) => b.match.score - a.match.score || (Date.parse(b.posted_at ?? "") || 0) - (Date.parse(a.posted_at ?? "") || 0));
  }

  const page = ordered.slice(f.page * PAGE_SIZE, f.page * PAGE_SIZE + PAGE_SIZE);
  const details = await loadDetails(page.map((j) => j.id));
  // A job closed since the pool was cached has no details row; leave it out rather than show a dead link.
  const jobs: ListedJob[] = page.flatMap((j) => {
    const { regions, haystack, insight, ...row } = j;
    void regions;
    void haystack;
    void insight; // the pool's copy is for ranking; the card gets the summary from details
    const d = details.get(j.id);
    if (!d) return [];
    return {
      ...row,
      source: d.source,
      apply_url: d.apply_url,
      snippet: d.snippet ?? null,
      insight: d.insight ?? null,
    };
  });

  return { jobs, total: hits.length, facets: facetsFor(pool, f, words, since), ranked };
}

/** Newest open jobs, for the home page. */
export async function searchJobs({ q = "", remote = false, page = 0 }: { q?: string; remote?: boolean; page?: number }) {
  const { jobs, total } = await browseJobs({ ...DEFAULT_FILTERS, q, mode: remote ? "remote" : "", sort: "new", page });
  return { jobs, total };
}

// ── Where they are ───────────────────────────────────────────────────────────

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

/** A rough "City, Region, Country" from Vercel's IP geolocation headers. Never stored. */
export function placeFromHeaders(h: Headers): string {
  const dec = (v: string | null) => {
    try {
      return v ? decodeURIComponent(v) : "";
    } catch {
      return "";
    }
  };
  const city = dec(h.get("x-vercel-ip-city"));
  const country = h.get("x-vercel-ip-country") ?? "";
  const region = country === "US" || country === "CA" ? (h.get("x-vercel-ip-country-region") ?? "") : "";
  let name = "";
  try {
    name = country ? (regionNames.of(country) ?? "") : "";
  } catch {
    name = "";
  }
  return [city, region, name].filter(Boolean).join(", ");
}
