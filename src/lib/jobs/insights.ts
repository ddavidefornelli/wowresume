/**
 * Server-side: reads each posting's full description with a model on OpenRouter and keeps the
 * facts the ranking needs: required and nice-to-have skills, years, level, role, visa, and a
 * one-line summary. Each job is read once. The description is never stored.
 *
 * Env: OPENROUTER_API_KEY, OPENROUTER_JOBS_MODEL (optional, a small fast model by default).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { complete } from "@/lib/resume/openrouter";
import { ROLE_LABEL, canonicalSkill, type Role } from "./classify";
import { fetchAts, fetchRemotive, type Ats } from "./sources";

const MODEL = process.env.OPENROUTER_JOBS_MODEL || "anthropic/claude-haiku-5.5";
const MAX_DESCRIPTION = 12_000;
const CONCURRENCY = 8;

const ROLES = Object.keys(ROLE_LABEL) as [Role, ...Role[]];

const Output = z.object({
  summary: z.string(),
  role: z.enum(ROLES),
  level: z.number().int().min(0).max(4).nullable(),
  min_years: z.number().int().min(0).max(30).nullable(),
  required_skills: z.array(z.string()),
  nice_skills: z.array(z.string()),
  requirements: z.array(z.string()),
  visa: z.enum(["yes", "no", "unknown"]),
});
const OUTPUT_SCHEMA = z.toJSONSchema(Output);
delete OUTPUT_SCHEMA.$schema;

export type Insight = z.infer<typeof Output>;

const SYSTEM = `You read one job posting and pull out the facts a candidate needs to judge whether they'd get hired.

## Fields
- summary: one plain sentence, at most 200 characters, on what the person will actually do. No hype, no company boilerplate.
- role: the closest category. ${ROLES.map((r) => `"${r}" (${ROLE_LABEL[r]})`).join(", ")}. "software" is for general software engineering that isn't clearly frontend, backend or full-stack.
- level: 0 internship, 1 entry level or new grad, 2 mid level, 3 senior, 4 staff, principal, director or above. Judge from the title, the years asked for and the scope. null only if there's no signal at all.
- min_years: the smallest number of years of experience it asks for, or null if it doesn't say.
- required_skills: concrete skills and technologies it requires (languages, frameworks, tools, platforms, methods like "distributed systems" or "A/B testing"). At most 12, most important first. Short canonical names: "Kubernetes", "TypeScript", "PostgreSQL". No soft skills.
- nice_skills: ones it lists as a plus, preferred or bonus. At most 8.
- requirements: other must-haves that aren't skills: a degree, a security clearance, a spoken language, work authorization, on-call, travel. At most 5, a few words each.
- visa: "yes" if it says it sponsors visas or work permits, "no" if it says it can't or requires existing work authorization, otherwise "unknown".

Use only what the posting says. Never invent requirements.`;

const list = (xs: string[], max: number) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of xs) {
    const t = raw.replace(/\s+/g, " ").trim().slice(0, 40);
    const name = canonicalSkill(t) ?? t;
    const k = name.toLowerCase();
    if (t && !seen.has(k)) {
      seen.add(k);
      out.push(name);
    }
  }
  return out.slice(0, max);
};

/** Trims to `max` characters on a word boundary. */
const short = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : max).replace(/[\s,;:(]+$/, "")}…`;
};

export async function analyzeJob(job: { title: string; company_name: string; location: string | null }, description: string): Promise<Insight> {
  const user = [
    `Title: ${job.title}`,
    `Company: ${job.company_name}`,
    `Location: ${job.location ?? "not given"}`,
    "",
    description.slice(0, MAX_DESCRIPTION),
  ].join("\n");
  const out = await complete("job_insight", Output, OUTPUT_SCHEMA, SYSTEM, user, 2500, MODEL);
  return {
    ...out,
    summary: out.summary.replace(/\s+/g, " ").trim().slice(0, 280),
    required_skills: list(out.required_skills, 12),
    nice_skills: list(out.nice_skills, 8),
    requirements: out.requirements.map((r) => short(r, 100)).filter(Boolean).slice(0, 5),
  };
}

type Pending = {
  id: string;
  source: string;
  external_id: string;
  company_id: string | null;
  company_name: string;
  title: string;
  location: string | null;
  snippet: string | null;
};

export type InsightRun = { analyzed: number; failed: number; pending: number; errors: string[] };

/**
 * Analyzes open jobs that have no insight yet, newest first, until `budgetMs` runs out.
 * Descriptions come from the same public feeds the sync reads (one request per company);
 * Adzuna only gives a short excerpt, so those are read from title and snippet.
 */
export async function analyzePending(db: SupabaseClient, budgetMs = 240_000, limit = 600): Promise<InsightRun> {
  const started = Date.now();
  const run: InsightRun = { analyzed: 0, failed: 0, pending: 0, errors: [] };

  const { data, error } = await db
    .from("jobs")
    .select("id, source, external_id, company_id, company_name, title, location, snippet, job_insights(job_id)")
    .is("closed_at", null)
    .is("job_insights", null)
    .order("posted_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw new Error(`loading pending jobs: ${error.message}`);
  const pending = (data ?? []) as Pending[];
  run.pending = pending.length;
  if (!pending.length) return run;

  const { data: companies } = await db.from("companies").select("id, name, ats, ats_slug");
  const byId = new Map((companies ?? []).map((c: { id: string; name: string; ats: Ats; ats_slug: string }) => [c.id, c]));

  // One feed request per company (or per aggregator), cached for this run.
  const feeds = new Map<string, Promise<Map<string, string>>>();
  const feedFor = (j: Pending): Promise<Map<string, string>> => {
    const key = j.company_id ?? j.source;
    let p = feeds.get(key);
    if (!p) {
      const c = j.company_id ? byId.get(j.company_id) : null;
      const load = c ? fetchAts(c.ats, c.ats_slug, c.name) : j.source === "remotive" ? fetchRemotive() : Promise.resolve([]);
      p = load
        .then((jobs) => new Map(jobs.map((x) => [x.external_id, x.description ?? ""])))
        .catch(() => new Map<string, string>());
      feeds.set(key, p);
    }
    return p;
  };

  let next = 0;
  const worker = async () => {
    while (next < pending.length && Date.now() - started < budgetMs) {
      const j = pending[next++];
      try {
        const feed = await feedFor(j);
        const description = feed.get(j.external_id) || j.snippet || "";
        const insight = await analyzeJob(j, description);
        const { error: e } = await db.from("job_insights").upsert({ job_id: j.id, ...insight, model: MODEL });
        if (e) throw new Error(e.message);
        run.analyzed++;
      } catch (e) {
        run.failed++;
        if (run.errors.length < 5) run.errors.push(`${j.id}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return run;
}
