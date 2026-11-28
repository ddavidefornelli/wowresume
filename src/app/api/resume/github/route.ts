import { ANALYSIS_VERSION, analyzeGithub } from "@/lib/resume/github-analysis";
import { GithubError, type GithubAnalysis } from "@/lib/resume/github-evidence";

/**
 * POST { login } → the projects, open-source contributions and skills for that GitHub account,
 * written from their code and commits (see src/lib/resume/github-analysis.ts).
 * Only public GitHub content is read and sent to the model; results are cached in memory for an hour.
 */

export const maxDuration = 120;

const LOGIN = /^[a-z\d](?:[a-z\d-]{0,38})$/i;
const CACHE_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; result: GithubAnalysis }>();

export async function POST(request: Request) {
  if (!process.env.OPENROUTER_API_KEY) {
    return Response.json({ error: "GitHub analysis isn't configured." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as { login?: unknown } | null;
  const login = typeof body?.login === "string" ? body.login.trim() : "";
  if (!LOGIN.test(login)) return Response.json({ error: "That doesn't look like a GitHub username." }, { status: 400 });

  // Versioned, so a change to the writing rules is never answered from the old cache.
  const key = `${ANALYSIS_VERSION}:${login.toLowerCase()}`;
  const now = Date.now();
  const hit = cache.get(key);
  // Same username again within the hour (retyping, reloads): don't pay for the analysis twice.
  if (hit && now - hit.at < CACHE_MS) return Response.json(hit.result);

  try {
    const result = await analyzeGithub(login, now);
    cache.set(key, { at: now, result });
    return Response.json(result);
  } catch (e) {
    if (e instanceof GithubError) return Response.json({ error: e.message }, { status: e.status });
    console.error("github analysis:", e instanceof Error ? e.message : e);
    return Response.json({ error: "We couldn't analyze that GitHub right now." }, { status: 502 });
  }
}
