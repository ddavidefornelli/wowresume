/**
 * Builds resume projects and open-source contributions from a GitHub username alone.
 * Runs in the browser and calls GitHub's public API directly, so nothing passes through our servers
 * and nobody has to sign in. Unauthenticated calls are limited per visitor's IP: 60 an hour
 * (one lookup uses up to 5) and 10 searches a minute (one lookup uses 1).
 */

import { isTech, newId, type Experience, type Project } from "./model";

const API = "https://api.github.com";
const MAX_PROJECTS = 4;

type Repo = {
  name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  forks_count: number;
  fork: boolean;
  archived: boolean;
  size: number;
  created_at: string;
  pushed_at: string;
};

type User = { login: string; name: string | null; blog: string | null; location: string | null; public_repos: number };

export type GithubImport = {
  login: string;
  name: string;
  website: string;
  location: string;
  projects: Project[];
  contributions: Experience | null; // merged pull requests to other people's repos
  languages: string[]; // most used first
};

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (res.status === 404) throw new Error("We couldn't find a GitHub account with that username.");
  if (res.status === 403 || res.status === 429) {
    throw new Error("GitHub is limiting requests right now. Try again in a few minutes.");
  }
  if (!res.ok) throw new Error("GitHub didn't answer. Try again in a moment.");
  return res.json() as Promise<T>;
}

// GitHub counts build files as languages; rename the useful ones and drop the rest.
const LANG_NAME: Record<string, string> = {
  Dockerfile: "Docker", "Jupyter Notebook": "Jupyter", HCL: "Terraform",
  Makefile: "", Procfile: "", Batchfile: "", CMake: "", Nix: "", Roff: "", "Vim Script": "",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (iso: string) => {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/**
 * Ranks repos by how much they say about the person: stars and forks first, then how much code
 * there is, whether it's live, and recent work. A description alone says little.
 */
function score(r: Repo, now: number) {
  const ageDays = (now - Date.parse(r.pushed_at)) / 86_400_000;
  const recency = Math.max(0, 1 - ageDays / 730); // fades out over two years
  return (
    r.stargazers_count * 3 + r.forks_count * 2 + (r.description ? 1 : 0) + (r.homepage ? 2 : 0) +
    recency * 4 + Math.min((r.size ?? 0) / 1000, 6)
  );
}

/** "my-cool_app" → "My Cool App", but leaves names that already look deliberate alone. */
function prettyName(name: string) {
  if (/[A-Z]/.test(name) || !/[-_]/.test(name)) return name;
  return name.split(/[-_]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

/**
 * A plain starter bullet from the repo description, shown until (or instead of, when the
 * bullet writer isn't configured) the README-based bullets arrive.
 */
function describe(name: string, desc: string) {
  const d = desc.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "");
  if (!d) return "";
  const first = d.split(" ")[0];
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  // Already starts with a past-tense verb ("made a small nn…"): just capitalize it.
  if (/^(built|made|wrote|created|[a-z]+ed)$/i.test(first)) return `${cap(d)}.`;
  // A present-tense verb ("creates…", "tries to…"): the project is the subject.
  if (/^[a-z]+(es|s)$/.test(first) && !/ss$/.test(first)) return `Built ${name}, which ${d}.`;
  // A full sentence ("This repo is…", "It lets you…"): leave it as written.
  if (/^(this|it|these|i|we)$/i.test(first) || /^\S+(\s\S+){0,3}\s(is|are|was|lets|helps|allows)\b/i.test(d)) {
    return `${cap(d)}.`;
  }
  // A noun phrase ("ai that generates…", "A CLI for…"): Built + phrase, keeping names like React or CLI.
  const lower = /^(a|an|the|my|simple|small|tiny|minimal|lightweight|fast|personal|another|basic)$/i.test(first);
  return `Built ${lower ? d.charAt(0).toLowerCase() + d.slice(1) : d}.`;
}

export async function importGithub(username: string, now = Date.now()): Promise<GithubImport> {
  const login = username.trim();
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(login)) throw new Error("That doesn't look like a GitHub username.");

  const [user, repos, contributions] = await Promise.all([
    get<User>(`/users/${login}`),
    get<Repo[]>(`/users/${login}/repos?per_page=100&sort=pushed&type=owner`),
    // A missing contributions section shouldn't sink the whole import.
    mergedPullRequests(login, now).catch(() => null),
  ]);

  const candidates = repos
    .filter((r) => !r.fork && !r.archived && r.name.toLowerCase() !== login.toLowerCase())
    .sort((a, b) => score(b, now) - score(a, now))
    .slice(0, MAX_PROJECTS);

  // Languages come from the repo list itself (each repo's main language), so a lookup stays cheap
  // enough to run as they type. Weighted toward repos they've touched recently.
  const totals = new Map<string, number>();
  for (const r of repos) {
    if (r.fork || !r.language) continue;
    totals.set(r.language, (totals.get(r.language) ?? 0) + 1 + score(r, now) / 10);
  }

  const projects: Project[] = candidates.map((r) => {
    const tech = [
      ...(r.language ? [LANG_NAME[r.language] ?? r.language] : []),
      ...(r.topics ?? []).map((t) => t.replace(/-/g, " ")).filter(isTech).slice(0, 3),
    ].filter(Boolean);

    const bullets: string[] = [];
    const d = r.description ? describe(prettyName(r.name), r.description) : "";
    bullets.push(d || `Built ${prettyName(r.name)}${tech.length ? ` with ${tech.slice(0, 2).join(" and ")}` : ""}.`);
    if (r.stargazers_count >= 5 || r.forks_count >= 3) {
      const parts = [
        r.stargazers_count ? `${r.stargazers_count} star${r.stargazers_count === 1 ? "" : "s"}` : "",
        r.forks_count ? `${r.forks_count} fork${r.forks_count === 1 ? "" : "s"}` : "",
      ].filter(Boolean);
      bullets.push(`Earned ${parts.join(" and ")} on GitHub.`);
    }

    const active = now - Date.parse(r.pushed_at) < 90 * 86_400_000;
    const id = newId();
    return {
      id,
      name: prettyName(r.name),
      tech: tech.filter((t, i) => tech.findIndex((u) => u.toLowerCase() === t.toLowerCase()) === i).join(", "),
      url: r.homepage?.trim() || r.html_url,
      start: monthYear(r.created_at),
      end: active ? "Present" : monthYear(r.pushed_at),
      bullets,
      source: "github",
    };
  });

  return {
    login: user.login,
    name: user.name?.trim() ?? "",
    website: user.blog?.trim() ?? "",
    location: user.location?.trim() ?? "",
    projects,
    contributions,
    languages: [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([l]) => LANG_NAME[l] ?? l)
      .filter(Boolean)
      .slice(0, 8),
  };
}

type SearchResult = { items: { title: string; repository_url: string; closed_at: string | null; created_at: string }[] };
type RepoInfo = { full_name: string; stargazers_count: number; html_url: string };

const stars = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

/** The PR title that says the most: skips chores like "bump version" and drops ticket tags. */
function bestTitle(titles: string[]) {
  const clean = titles.map((t) =>
    t.replace(/^\s*(\[[^\]]*\]|[A-Z]+-\d+:?|\w+(\([^)]*\))?!?:)\s*/g, "").trim().replace(/[.\s]+$/, ""),
  );
  const chore = /^(bump|chore|merge|release|revert|update (deps|dependencies|version)|v?\d+\.\d+)|typo/i;
  const good = clean.filter((t) => t.length >= 12 && !chore.test(t));
  const pick = (good.length ? good : clean).reduce((a, b) => (b.length > a.length && b.length <= 90 ? b : a), "");
  return pick.charAt(0).toUpperCase() + pick.slice(1);
}

/**
 * Pull requests they got merged into repos they don't own: the strongest signal of
 * open-source work, and something their own repo list doesn't show.
 */
async function mergedPullRequests(login: string, now: number): Promise<Experience | null> {
  const q = encodeURIComponent(`is:pr author:${login} is:merged -user:${login}`);
  const { items } = await get<SearchResult>(`/search/issues?q=${q}&sort=created&order=desc&per_page=100`);
  if (!items.length) return null;

  const byRepo = new Map<string, SearchResult["items"]>();
  for (const pr of items) byRepo.set(pr.repository_url, [...(byRepo.get(pr.repository_url) ?? []), pr]);

  // Look up stars for the repos they contributed to most, then lead with the best known.
  const top = [...byRepo.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  const infos = await Promise.all(top.map(([url]) => get<RepoInfo>(url).catch(() => null)));
  const repos = top
    .map(([, prs], i) => ({ prs, info: infos[i] }))
    .filter((x): x is { prs: SearchResult["items"]; info: RepoInfo } => x.info !== null)
    .sort((a, b) => b.info.stargazers_count - a.info.stargazers_count)
    .slice(0, 3);
  if (!repos.length) return null;

  const dates = items.map((p) => Date.parse(p.closed_at ?? p.created_at)).filter(Number.isFinite);
  const first = Math.min(...dates);
  const last = Math.max(...dates);

  return {
    id: newId(),
    title: "Open Source Contributor",
    company: repos.map((r) => r.info.full_name).join(", "),
    location: "Remote",
    start: monthYear(new Date(first).toISOString()),
    end: now - last < 90 * 86_400_000 ? "Present" : monthYear(new Date(last).toISOString()),
    bullets: repos.map(({ prs, info }) => {
      const n = prs.length >= 100 ? "100+" : String(prs.length);
      const popular = info.stargazers_count >= 50 ? ` (${stars(info.stargazers_count)} stars)` : "";
      const title = bestTitle(prs.map((p) => p.title));
      return `Merged ${n} pull request${prs.length === 1 ? "" : "s"} into ${info.full_name}${popular}, including "${title}".`;
    }),
    source: "github",
  };
}
