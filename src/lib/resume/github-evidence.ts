/**
 * Server-side: collects what someone actually did on GitHub, so the resume can be written from
 * evidence rather than from one-line repo descriptions.
 *
 * Per candidate repo: README, dependency manifests, top-level file layout, language breakdown,
 * and the person's own commits (messages, count, first and last date). Plus pull requests they
 * got merged into other people's repos.
 *
 * File contents come from raw.githubusercontent.com (no API rate limit). API calls use
 * GITHUB_TOKEN when set (5,000/hour); without it GitHub allows 60/hour per server IP,
 * which is about two analyses.
 */

import type { Experience, Project, Skills } from "./model";

/** What /api/resume/github returns: ready-to-use resume sections. */
export type GithubAnalysis = {
  login: string;
  name: string;
  website: string;
  location: string;
  projects: Project[];
  contributions: Experience | null;
  skills: Skills;
};

const API = "https://api.github.com";
const RAW = "https://raw.githubusercontent.com";
const CANDIDATES = 9;
const TREE_PATHS = 160;
const SITE_CHARS = 2500;
const README_CHARS = 7000;
const MANIFEST_CHARS = 2500;
const MANIFESTS = [
  "package.json", "requirements.txt", "pyproject.toml", "Cargo.toml", "go.mod", "Gemfile",
  "pom.xml", "build.gradle", "build.gradle.kts", "composer.json", "pubspec.yaml", "Package.swift",
  "CMakeLists.txt", "environment.yml", "Dockerfile", "docker-compose.yml",
];

export class GithubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function api<T>(path: string): Promise<{ data: T; link: string | null }> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, { headers, signal: AbortSignal.timeout(10_000) });
  if (res.status === 404) throw new GithubError("We couldn't find a GitHub account with that username.", 404);
  if (res.status === 403 || res.status === 429) throw new GithubError("GitHub is limiting requests right now.", 429);
  if (res.status === 409) return { data: [] as T, link: null }; // empty repository
  if (!res.ok) throw new GithubError(`GitHub answered ${res.status}.`, 502);
  return { data: (await res.json()) as T, link: res.headers.get("link") };
}

async function raw(owner: string, repo: string, file: string, max: number): Promise<string> {
  try {
    const res = await fetch(`${RAW}/${owner}/${repo}/HEAD/${file}`, { signal: AbortSignal.timeout(6000) });
    return res.ok ? (await res.text()).slice(0, max) : "";
  } catch {
    return "";
  }
}

/** Strips badges, images and HTML so the README budget goes to prose and code. */
const cleanReadme = (md: string) =>
  md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Keeps the parts of a package.json that say something about the stack. */
function trimManifest(file: string, text: string) {
  if (file !== "package.json") return text.slice(0, MANIFEST_CHARS);
  try {
    const p = JSON.parse(text);
    return JSON.stringify({
      name: p.name, description: p.description, scripts: p.scripts,
      dependencies: Object.keys(p.dependencies ?? {}), devDependencies: Object.keys(p.devDependencies ?? {}),
    }).slice(0, MANIFEST_CHARS);
  } catch {
    return text.slice(0, MANIFEST_CHARS);
  }
}

type Repo = {
  name: string; full_name: string; description: string | null; html_url: string; homepage: string | null;
  language: string | null; topics?: string[]; stargazers_count: number; forks_count: number;
  fork: boolean; archived: boolean; created_at: string; pushed_at: string; size: number; owner: { login: string };
  default_branch: string;
};
type Commit = { commit: { message: string; author: { date: string } | null; committer: { date: string } | null } };

export type RepoEvidence = {
  repo: string;
  url: string;
  homepage: string;
  description: string;
  topics: string[];
  stars: number;
  forks: number;
  createdAt: string;
  pushedAt: string;
  languages: Record<string, number>; // percent of code
  yourCommits: number; // commits authored by them (lower bound when it can't be counted exactly)
  firstCommit: string | null; // ISO dates of their own first and last commits
  lastCommit: string | null;
  commitMessages: string[]; // their most recent commit subjects
  files: string[]; // top-level layout
  tree: string[]; // source files across the repo, the ones that show its architecture
  manifests: Record<string, string>;
  readme: string;
  site: string; // text of the live site when the repo links one
};

export type ContributionEvidence = {
  repo: string;
  description: string;
  stars: number;
  language: string;
  mergedPRs: number;
  prTitles: string[];
  first: string;
  last: string;
};

export type Evidence = {
  login: string;
  name: string;
  website: string;
  location: string;
  bio: string;
  repos: RepoEvidence[];
  contributions: ContributionEvidence[];
};

/** Repos most likely to be worth a resume line: their own work, starred, recent, substantial, live. */
function rank(r: Repo, now: number) {
  const age = (now - Date.parse(r.pushed_at)) / 86_400_000;
  return (
    r.stargazers_count * 3 + r.forks_count * 2 + (r.description ? 1 : 0) + (r.homepage ? 2 : 0) +
    Math.max(0, 1 - age / 730) * 6 + Math.min(r.size / 1000, 6)
  );
}

// Paths that say nothing about the work: dependencies, build output, assets, lockfiles.
const NOISE = /(^|\/)(node_modules|dist|build|out|\.next|vendor|target|venv|\.venv|__pycache__|coverage|\.git|public\/fonts)\/|\.(png|jpe?g|gif|svg|ico|webp|woff2?|ttf|otf|mp[34]|wav|lock|map|min\.js)$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|\.DS_Store|LICENSE)$/i;

/**
 * The repo's files, so the model can see its architecture (API routes, migrations, tests, CI)
 * and not only the top level. One API call for the whole tree.
 */
async function treeOf(r: Repo): Promise<string[]> {
  const { data } = await api<{ tree?: { path: string; type: string }[] }>(
    `/repos/${r.full_name}/git/trees/${encodeURIComponent(r.default_branch || "HEAD")}?recursive=1`,
  );
  const paths = (data.tree ?? []).filter((t) => t.type === "blob" && !NOISE.test(t.path)).map((t) => t.path);
  // Shallow paths first: they outline the structure; deep ones fill in detail.
  return paths.sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b)).slice(0, TREE_PATHS);
}

/** Only public web addresses: no IPs, no local names, http(s) on default ports. */
function safeUrl(raw: string): URL | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password) return null;
    const h = u.hostname.toLowerCase();
    if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || /(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h)) return null;
    return u;
  } catch {
    return null;
  }
}

/** What the live site says about itself: title, description, headings and some text. */
async function siteText(homepage: string): Promise<string> {
  const u = safeUrl(homepage);
  if (!u || /github\.com$/i.test(u.hostname)) return "";
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(5000), redirect: "follow", headers: { "user-agent": "wowresume/1.0 (+https://www.wowresume.app)" } });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return "";
    const html = (await res.text()).slice(0, 300_000);
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const desc = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)/i)?.[1] ?? "";
    const body = html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, " ")
      .trim();
    return [title.trim() && `Title: ${title.trim()}`, desc && `Description: ${desc}`, body].filter(Boolean).join("\n").slice(0, SITE_CHARS);
  } catch {
    return "";
  }
}

/** Their own commits in a repo: recent messages from page 1, true first commit from the last page. */
async function commitsBy(login: string, r: Repo) {
  const first = await api<Commit[]>(`/repos/${r.full_name}/commits?author=${login}&per_page=100`);
  const page1 = first.data;
  if (!page1.length) return { count: 0, firstDate: null, lastDate: null, messages: [] as string[] };
  const date = (c: Commit) => c.commit.author?.date ?? c.commit.committer?.date ?? null;
  let count = page1.length;
  let oldest = page1[page1.length - 1];
  const last = first.link?.match(/<([^>]+)>;\s*rel="last"/)?.[1];
  if (last) {
    const pages = Number(new URL(last).searchParams.get("page") ?? "1");
    const tail = (await api<Commit[]>(last)).data;
    if (tail.length) {
      oldest = tail[tail.length - 1];
      count = (pages - 1) * 100 + tail.length;
    }
  }
  const messages = page1
    .map((c) => c.commit.message.split("\n")[0].trim())
    .filter((m) => m && !/^merge (pull request|branch)/i.test(m))
    .slice(0, 60);
  return { count, firstDate: date(oldest), lastDate: date(page1[0]), messages };
}

async function repoEvidence(login: string, r: Repo): Promise<RepoEvidence> {
  const [langs, commits, contents, readme, tree, site] = await Promise.all([
    api<Record<string, number>>(`/repos/${r.full_name}/languages`).then((x) => x.data).catch(() => ({})),
    commitsBy(login, r).catch(() => ({ count: 0, firstDate: null, lastDate: null, messages: [] as string[] })),
    api<{ name: string; type: string }[]>(`/repos/${r.full_name}/contents/`).then((x) => x.data).catch(() => []),
    (async () => {
      for (const f of ["README.md", "readme.md", "Readme.md", "README.rst", "README"]) {
        const t = await raw(r.owner.login, r.name, f, README_CHARS * 2);
        if (t) return cleanReadme(t).slice(0, README_CHARS);
      }
      return "";
    })(),
    treeOf(r).catch(() => [] as string[]),
    r.homepage ? siteText(r.homepage) : Promise.resolve(""),
  ]);

  const files = Array.isArray(contents) ? contents.map((c) => (c.type === "dir" ? `${c.name}/` : c.name)) : [];
  const present = MANIFESTS.filter((m) => files.includes(m));
  const manifests: Record<string, string> = {};
  await Promise.all(
    present.slice(0, 5).map(async (m) => {
      const t = await raw(r.owner.login, r.name, m, MANIFEST_CHARS * 4);
      if (t) manifests[m] = trimManifest(m, t);
    }),
  );

  const total = Object.values(langs).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.fromEntries(
    Object.entries(langs)
      .sort((a, b) => b[1] - a[1])
      .map(([l, n]) => [l, Math.round((n / total) * 100)] as const)
      .filter(([, pct]) => pct >= 1)
      .slice(0, 6),
  );

  return {
    repo: r.name,
    url: r.html_url,
    homepage: r.homepage?.trim() ?? "",
    description: r.description ?? "",
    topics: r.topics ?? [],
    stars: r.stargazers_count,
    forks: r.forks_count,
    createdAt: r.created_at,
    pushedAt: r.pushed_at,
    languages,
    yourCommits: commits.count,
    firstCommit: commits.firstDate,
    lastCommit: commits.lastDate,
    commitMessages: commits.messages,
    files: files.slice(0, 40),
    tree,
    manifests,
    readme,
    site,
  };
}

type Search = { items: { title: string; repository_url: string; closed_at: string | null; created_at: string }[] };
type RepoInfo = { full_name: string; description: string | null; stargazers_count: number; language: string | null };

async function contributionEvidence(login: string): Promise<ContributionEvidence[]> {
  const q = encodeURIComponent(`is:pr author:${login} is:merged -user:${login}`);
  const { items } = (await api<Search>(`/search/issues?q=${q}&sort=created&order=desc&per_page=100`)).data;
  const byRepo = new Map<string, Search["items"]>();
  for (const pr of items) byRepo.set(pr.repository_url, [...(byRepo.get(pr.repository_url) ?? []), pr]);
  const top = [...byRepo.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4);
  const out = await Promise.all(
    top.map(async ([url, prs]) => {
      const info = (await api<RepoInfo>(url).catch(() => null))?.data;
      if (!info) return null;
      const dates = prs.map((p) => p.closed_at ?? p.created_at).sort();
      return {
        repo: info.full_name,
        description: info.description ?? "",
        stars: info.stargazers_count,
        language: info.language ?? "",
        mergedPRs: prs.length,
        prTitles: prs.slice(0, 12).map((p) => p.title.trim()),
        first: dates[0],
        last: dates[dates.length - 1],
      };
    }),
  );
  return out.filter((x): x is ContributionEvidence => x !== null);
}

export async function gatherEvidence(login: string, now = Date.now()): Promise<Evidence> {
  const [user, repos] = await Promise.all([
    api<{ login: string; name: string | null; blog: string | null; location: string | null; bio: string | null }>(`/users/${login}`),
    api<Repo[]>(`/users/${login}/repos?per_page=100&type=owner&sort=pushed`),
  ]);
  const candidates = repos.data
    .filter((r) => !r.fork && r.size > 0 && r.name.toLowerCase() !== login.toLowerCase())
    .sort((a, b) => rank(b, now) - rank(a, now))
    .slice(0, CANDIDATES);

  const [repoEv, contributions] = await Promise.all([
    Promise.all(candidates.map((r) => repoEvidence(user.data.login, r))),
    contributionEvidence(user.data.login).catch(() => []),
  ]);

  return {
    login: user.data.login,
    name: user.data.name?.trim() ?? "",
    website: user.data.blog?.trim() ?? "",
    location: user.data.location?.trim() ?? "",
    bio: user.data.bio?.trim() ?? "",
    repos: repoEv,
    contributions,
  };
}
