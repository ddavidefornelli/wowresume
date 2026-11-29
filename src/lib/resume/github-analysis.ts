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
import { complete } from "./openrouter";

const MAX_PROJECTS = 4;
/** Bullets longer than this (without ** markers) wrap to a second line; the model aims for it. */
const TARGET_CHARS = 92;
const MAX_CHARS = 102;
/** Bump when the prompt or rules change, so cached analyses written under the old rules aren't served. */
export const ANALYSIS_VERSION = 4;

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

const SYSTEM = `You are a senior technical recruiter who rewrites engineers' resumes for top tech companies. From evidence about someone's public GitHub, you write the Projects, open-source and Technical Skills parts of their one-page software engineering resume (Jake Ryan's LaTeX template). Your goal: a hiring manager reads it and wants to interview this person. Every line must be specific, true to the evidence, and impressive for the right reasons.

## The evidence
For each candidate repository: README, dependency manifests, the file tree (paths across the repo), language breakdown in percent, stars and forks, the text of its live site when it has one, and the person's OWN commits: how many, when, and their recent commit messages. Separately: pull requests they got merged into other people's repositories.

Read it like an engineer doing a code review. The file tree shows the architecture (API routes, database migrations, background jobs, tests, CI, infra). The manifests show the real stack. The commit messages show what they built feature by feature. The live site shows what the product does for its users.

## Choose the projects
Pick up to ${MAX_PROJECTS} repositories that best prove engineering ability, strongest first. Judge substance, not polish of the description:
- Strong: a real product or tool that is deployed or used; several features shipped (see commit messages and file tree); a non-trivial stack (database, auth, background jobs, AI, real-time, APIs); tests or CI; stars or users; a hard technical problem (a game AI, a compiler, a model trained from scratch).
- Weak, leave out unless there is nothing better: personal websites and portfolios, CV or dotfile repos, tutorials and course exercises ("following X's tutorial"), unmodified templates, repos with almost no code or a handful of "first commit"/"ciao" commits.
- A few commits can still be a strong project when the file tree shows a large, finished codebase (work may have been squashed or written elsewhere).
Use the exact "repo" value you were given.

## Write each project
- name: the product's proper name, from the README title or the live site (e.g. "Prune", not "prune-website").
- tech: 3 or 4 items that define the stack, in this order: main framework or language, data or backend layer, then the most notable platform, AI or infra piece. Take them from manifests and files (e.g. "Next.js, TypeScript, Supabase, OpenRouter"). Never list minor libraries, UI kits, auth widgets, linters or analytics.
- bullets: 3 for the strongest project, 2 or 3 for the others. Each bullet covers a different angle, in this order of preference:
  1. What it is and who it serves: the product in one line, with the core technology.
  2. The most impressive technical piece: an architecture decision, a hard algorithm, an integration, data pipeline, real-time sync, AI feature.
  3. Engineering quality or reach: tests, CI, performance, SEO, security, deployment, scale, users.

## How every bullet reads
- Formula: strong past-tense verb + the specific thing built + how (technology or technique) + why it matters or the result. "Built a job feed that merges **Greenhouse**, Lever and Ashby APIs into one ranked list."
- Specific beats general: name the actual feature, data source, algorithm, or system. Never "a web app", "various features", "improved user experience".
- Verbs: Built, Designed, Shipped, Engineered, Implemented, Trained, Automated, Integrated, Optimized, Deployed. No "I", "my", "helped", "worked on", "responsible for".
- At most ${TARGET_CHARS} characters including spaces (the ** markers don't count), so it fits on one line. Clear, plain English; no buzzwords ("robust", "seamless", "leveraging", "cutting-edge", "comprehensive", "various").
- Bold 1 or 2 keywords a recruiter scans for with **double asterisks**: a technology, a technique, or a number. Never a whole phrase.
- Numbers only when the evidence states them (stars, users, sources, dataset size, accuracy, scores, measured speedups, pages). Counting things you can see in the evidence is fine ("3 job APIs", "20 companies"). Never mention commit counts. Never invent users, metrics or results.
- Ignore boilerplate: a default README from a starter template says nothing about the project; use the file tree, manifests, commits and site instead.

## Open-source contributions
If there are merged pull requests to other people's repositories, write 1 or 2 bullets (one per notable repository, the best known first) in the same style, saying what they contributed and how many pull requests were merged. If there are none, return an empty list.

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
      liveSite: r.homepage || null,
      liveSiteText: r.site || null,
      fileTree: r.tree.length ? r.tree : r.files,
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

const plainLength = (b: string) => b.replace(/\*\*/g, "").trim().length;

const Shortened = z.object({ bullets: z.array(z.string()) });
const SHORTENED_SCHEMA = z.toJSONSchema(Shortened);
delete SHORTENED_SCHEMA.$schema;

const SHORTEN = `Rewrite each resume bullet you are given so it is at most ${TARGET_CHARS} characters including spaces (** markers don't count). Keep the most specific facts, the technology names and the same **bold** keywords (at most 2); cut filler words first. Start with a strong past-tense verb. Return exactly one bullet per input bullet, in the same order.`;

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

