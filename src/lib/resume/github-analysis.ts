/**
 * Server-side: turns a GitHub username into resume sections. Gathers the evidence (see
 * github-evidence.ts), has a model on OpenRouter choose the projects and write the bullets and
 * skills, then sets dates, links and ordering from the evidence itself.
 *
 * Env: OPENROUTER_API_KEY (required), OPENROUTER_MODEL (optional), GITHUB_TOKEN (strongly recommended).
 */

import { z } from "zod";
import { gatherEvidence, type Evidence, type GithubAnalysis } from "./github-evidence";
import { newId, type Experience, type Project, type Skills } from "./model";

const OPENROUTER = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";
const MAX_PROJECTS = 4;
/** Bullets longer than this (without ** markers) wrap to a second line; the model aims for it. */
const TARGET_CHARS = 85;
const MAX_CHARS = 95;
/** Bump when the prompt or rules change, so cached analyses written under the old rules aren't served. */
export const ANALYSIS_VERSION = 3;

const Output = z.object({
  projects: z.array(
    z.object({
      repo: z.string(),
      name: z.string(),
      tech: z.array(z.string()),
      bullets: z.array(z.string()),
    }),
  ),
  contributionBullets: z.array(z.string()),
  skills: z.object({
    languages: z.array(z.string()),
    frameworks: z.array(z.string()),
    tools: z.array(z.string()),
    libraries: z.array(z.string()),
  }),
});
const OUTPUT_SCHEMA = z.toJSONSchema(Output);
delete OUTPUT_SCHEMA.$schema;

const SYSTEM = `You are an experienced technical recruiter and resume writer. From evidence about someone's public GitHub, you write the Projects, open-source, and Technical Skills parts of their one-page software engineering resume (Jake Ryan's LaTeX template).

## The evidence
For each candidate repository: README, dependency manifests (package.json and so on), top-level files, language breakdown in percent, stars and forks, and the person's OWN commits: how many, and their recent commit messages. Separately: pull requests they got merged into other people's repositories.

## Choose the projects
Pick the ${MAX_PROJECTS} (or fewer) repositories that best show engineering ability to a hiring manager, best first. Prefer real, substantial work: many commits of their own, a non-trivial stack, a real problem solved, users or stars. Leave out tutorials, course exercises, unmodified templates or starters, near-empty repos, and dotfiles, unless there is nothing better. Use the exact "repo" value you were given.

## Write each project
- name: the project's proper name as the README presents it (e.g. "Namelarp", not "namelarp-v2-final").
- tech: 2 to 4 of the most important technologies, from the manifests, files, and languages: real frameworks and libraries (Next.js, PyTorch, Supabase), not generic words. Proper capitalization.
- bullets: 2 per project (3 only for the strongest project). A recruiter scans each one in two seconds.

## How every bullet reads
- Plain English a 9-year-old could follow. Short, common words. One idea per bullet. No jargon except the names of technologies.
- Shape: verb + what it does + how or with what. "Built a to-do app that syncs live between friends with **Supabase**."
- At most ${TARGET_CHARS} characters including spaces (the ** markers don't count). Aim for 8 to 14 words.
- Start with a simple past-tense verb: Built, Made, Added, Wrote, Trained, Fixed, Set up, Shipped. No "I" or "my".
- Say what it does for a person, then how. Pick the single most interesting fact from the evidence: the commit messages show what they really did.
- Cut filler: no "including", "in order to", "various", "robust", "seamless", "leveraging", "comprehensive", lists of more than two things, or clauses joined with "and then".
- Bold the 1 or 2 words a recruiter looks for, with **double asterisks**: a technology, a technique, or a number. Never bold a whole phrase.
- Numbers only when the evidence states them (stars, dataset size, score, players, pages). Never mention commit counts. Never invent users, metrics, or speedups.
- Do not describe boilerplate. A default README from a starter template (e.g. "This is a Next.js project bootstrapped with create-next-app") says nothing about the project: use the code layout, manifests, and commit messages instead.

## Open-source contributions
If there are merged pull requests to other people's repositories, write 1 or 2 bullets (one per notable repository, the best known first) in the same style, saying what they added there and how many pull requests were merged. If there are none, return an empty list.

## Technical skills
Fill the four lists from what the evidence shows they really use (most used first, at most 8 each, no duplicates across lists): languages; frameworks; tools (databases, cloud, DevOps, build and test tools); libraries. Only include things that appear in the evidence.`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (iso: string) => {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
/**
 * Start and end from their own first and last commits. "Present" only when they committed in the
 * last 30 days; work that all happened within one month shows as that month alone ("Oct 2026").
 */
function span(firstIso: string, lastIso: string, now: number) {
  const start = monthYear(firstIso);
  if (now - Date.parse(lastIso) < 30 * 86_400_000) return { start, end: "Present" };
  const end = monthYear(lastIso);
  return { start, end: end === start ? "" : end };
}

/** What the model sees: the evidence, minus the fields only our code needs. */
function forModel(ev: Evidence) {
  return {
    person: { login: ev.login, name: ev.name, bio: ev.bio },
    repositories: ev.repos.map((r) => ({
      repo: r.repo,
      description: r.description,
      topics: r.topics,
      stars: r.stars,
      forks: r.forks,
      languagesPercent: r.languages,
      theirCommits: r.yourCommits,
      activeFrom: (r.firstCommit ?? r.createdAt).slice(0, 7),
      activeUntil: (r.lastCommit ?? r.pushedAt).slice(0, 7),
      theirRecentCommitMessages: r.commitMessages,
      topLevelFiles: r.files,
      manifests: r.manifests,
      readme: r.readme || "(no README)",
    })),
    mergedPullRequestsToOtherRepos: ev.contributions.map((c) => ({
      repo: c.repo,
      description: c.description,
      stars: c.stars,
      language: c.language,
      mergedPRs: c.mergedPRs,
      prTitles: c.prTitles,
    })),
  };
}

/** One structured-output call through OpenRouter, validated against the schema. */
async function complete<T>(name: string, schema: z.ZodType<T>, jsonSchema: object, system: string, user: string): Promise<T> {
  const res = await fetch(OPENROUTER, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(100_000),
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
      max_tokens: 6000,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: { name, strict: true, schema: jsonSchema } },
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  // Some models wrap JSON in a code fence even with a schema.
  const text = (data.choices?.[0]?.message?.content ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  return schema.parse(JSON.parse(text));
}

const plainLength = (b: string) => b.replace(/\*\*/g, "").trim().length;

const Shortened = z.object({ bullets: z.array(z.string()) });
const SHORTENED_SCHEMA = z.toJSONSchema(Shortened);
delete SHORTENED_SCHEMA.$schema;

const SHORTEN = `Rewrite each resume bullet you are given so it is at most ${TARGET_CHARS} characters including spaces (** markers don't count). Keep the same facts and the same **bold** keywords (at most 2). Use short, plain words a 9-year-old could follow, and start with a simple past-tense verb. Return exactly one bullet per input bullet, in the same order.`;

/**
 * Models don't count characters reliably, so bullets that would still wrap to a second line get
 * one targeted rewrite. Edits the arrays in place; on any failure the originals stay.
 */
async function shortenLongBullets(lists: string[][]) {
  const long: { list: string[]; i: number }[] = [];
  for (const list of lists) list.forEach((b, i) => plainLength(b) > MAX_CHARS && long.push({ list, i }));
  if (!long.length) return;
  try {
    const { bullets } = await complete(
      "shorter_bullets",
      Shortened,
      SHORTENED_SCHEMA,
      SHORTEN,
      JSON.stringify({ bullets: long.map(({ list, i }) => list[i]) }),
    );
    if (bullets.length !== long.length) return;
    long.forEach(({ list, i }, n) => {
      if (plainLength(bullets[n]) < plainLength(list[i])) list[i] = bullets[n].trim();
    });
  } catch {
    // Keep the longer bullets rather than fail the whole analysis.
  }
}

export async function analyzeGithub(login: string, now: number): Promise<GithubAnalysis> {
  const ev = await gatherEvidence(login, now);
  const empty: Skills = { languages: "", frameworks: "", tools: "", libraries: "" };
  const base = { login: ev.login, name: ev.name, website: ev.website, location: ev.location };
  if (!ev.repos.length && !ev.contributions.length) return { ...base, projects: [], contributions: null, skills: empty };

  const out = await complete("github_resume", Output, OUTPUT_SCHEMA, SYSTEM, JSON.stringify(forModel(ev)));
  await shortenLongBullets([...out.projects.map((p) => p.bullets), out.contributionBullets]);

  // Dates, links and ordering come from the evidence; the model only chooses and writes.
  const byRepo = new Map(ev.repos.map((r) => [r.repo.toLowerCase(), r]));
  const projects: Project[] = out.projects
    .map((p) => ({ p, r: byRepo.get(p.repo.toLowerCase()) }))
    .filter((x): x is { p: (typeof out.projects)[number]; r: Evidence["repos"][number] } => Boolean(x.r))
    .slice(0, MAX_PROJECTS)
    .map(({ p, r }) => ({
      id: newId(),
      name: p.name.trim() || r.repo,
      tech: p.tech.slice(0, 4).join(", "),
      url: r.homepage || r.url,
      ...span(r.firstCommit ?? r.createdAt, r.lastCommit ?? r.pushedAt, now),
      bullets: p.bullets.map((b) => b.trim()).filter(Boolean).slice(0, 3),
      source: "github" as const,
    }));

  let contributions: Experience | null = null;
  if (ev.contributions.length && out.contributionBullets.length) {
    const firsts = ev.contributions.map((c) => c.first).sort();
    const lasts = ev.contributions.map((c) => c.last).sort();
    contributions = {
      id: newId(),
      title: "Open Source Contributor",
      company: [...ev.contributions].sort((a, b) => b.stars - a.stars).slice(0, 3).map((c) => c.repo).join(", "),
      location: "Remote",
      ...span(firsts[0], lasts[lasts.length - 1], now),
      bullets: out.contributionBullets.map((b) => b.trim()).filter(Boolean).slice(0, 2),
      source: "github",
    };
  }

  const list = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].slice(0, 8).join(", ");
  return {
    ...base,
    projects,
    contributions,
    skills: {
      languages: list(out.skills.languages),
      frameworks: list(out.skills.frameworks),
      tools: list(out.skills.tools),
      libraries: list(out.skills.libraries),
    },
  };
}

