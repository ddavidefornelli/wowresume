import { describeTags } from "./classify";
import { clean, looksRemote, toDate, toPlainText, toSnippet } from "./text";

/**
 * Adapters for the public job sources we're allowed to use. Each returns jobs in one shape.
 *
 * ATS boards (Greenhouse, Lever, Ashby): companies publish these so other sites can show their jobs.
 * Aggregators, each with its own terms we must keep:
 *   - Remotive: link to the Remotive URL, name Remotive as the source, don't gate listings behind
 *     sign-up, don't pass them on to Google Jobs (so no JobPosting markup), at most 4 fetches a day.
 *   - Adzuna: show "Jobs by Adzuna" with a link, send users through their redirect_url.
 */

export type Ats = "greenhouse" | "lever" | "ashby";
export type Source = Ats | "remotive" | "adzuna";

export type FetchedJob = {
  external_id: string;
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
  /** The full description as plain text, for the insights model. Never saved. */
  description?: string;
};

const UA = "wowresume-jobs/1.0 (+https://www.wowresume.app)";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { accept: "application/json", "user-agent": UA },
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

// ── Greenhouse ───────────────────────────────────────────────────────────────

type GreenhouseJob = {
  id: number | string;
  title: string;
  absolute_url: string;
  company_name?: string;
  location?: { name?: string };
  content?: string;
  departments?: { name?: string }[];
  first_published?: string;
  updated_at?: string;
};

async function greenhouse(slug: string, company: string): Promise<FetchedJob[]> {
  const data = await getJson<{ jobs: GreenhouseJob[] }>(
    `https://boards-api.greenhouse.io/v1/boards/${enc(slug)}/jobs?content=true`,
  );
  return (data.jobs ?? []).map((j) => {
    const location = clean(j.location?.name);
    return {
      external_id: String(j.id),
      company_name: clean(j.company_name) ?? company,
      title: clean(j.title) ?? "Untitled role",
      location,
      remote: looksRemote(location, j.title),
      employment_type: null,
      department: clean(j.departments?.[0]?.name),
      salary: null,
      tags: describeTags(toPlainText(j.content)),
      snippet: toSnippet(j.content),
      apply_url: j.absolute_url,
      description: toPlainText(j.content),
      posted_at: toDate(j.first_published ?? j.updated_at),
    };
  });
}

// ── Lever ────────────────────────────────────────────────────────────────────

type LeverJob = {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  descriptionPlain?: string;
  categories?: { location?: string; commitment?: string; team?: string; department?: string };
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
};

function leverSalary(r: LeverJob["salaryRange"]): string | null {
  if (!r?.min || !r.max) return null;
  const f = new Intl.NumberFormat("en", { style: "currency", currency: r.currency || "USD", maximumFractionDigits: 0 });
  const per = r.interval?.includes("hour") ? "/hr" : r.interval?.includes("year") ? "/yr" : "";
  return `${f.format(r.min)}–${f.format(r.max)}${per}`;
}

async function lever(slug: string, company: string): Promise<FetchedJob[]> {
  const data = await getJson<LeverJob[]>(`https://api.lever.co/v0/postings/${enc(slug)}?mode=json`);
  return (Array.isArray(data) ? data : []).map((j) => {
    const location = clean(j.categories?.location);
    return {
      external_id: j.id,
      company_name: company,
      title: clean(j.text) ?? "Untitled role",
      location,
      remote: j.workplaceType === "remote" || looksRemote(location),
      employment_type: clean(j.categories?.commitment, 60),
      department: clean(j.categories?.department ?? j.categories?.team),
      salary: leverSalary(j.salaryRange),
      tags: describeTags(j.descriptionPlain ?? ""),
      snippet: toSnippet(j.descriptionPlain),
      apply_url: j.hostedUrl,
      description: j.descriptionPlain ?? "",
      posted_at: toDate(j.createdAt),
    };
  });
}

// ── Ashby ────────────────────────────────────────────────────────────────────

type AshbyJob = {
  id: string;
  title: string;
  jobUrl: string;
  location?: string;
  department?: string;
  employmentType?: string;
  isRemote?: boolean;
  isListed?: boolean;
  workplaceType?: string;
  publishedAt?: string;
  descriptionPlain?: string;
  compensation?: { compensationTierSummary?: string };
};

const ASHBY_TYPES: Record<string, string> = {
  FullTime: "Full-time",
  PartTime: "Part-time",
  Intern: "Internship",
  Contract: "Contract",
  Temporary: "Temporary",
};

async function ashby(slug: string, company: string): Promise<FetchedJob[]> {
  const data = await getJson<{ jobs: AshbyJob[] }>(
    `https://api.ashbyhq.com/posting-api/job-board/${enc(slug)}?includeCompensation=true`,
  );
  return (data.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .map((j) => ({
      external_id: j.id,
      company_name: company,
      title: clean(j.title) ?? "Untitled role",
      location: clean(j.location),
      // Ashby sets isRemote on hybrid roles too; trust workplaceType when it's there.
      remote: j.workplaceType ? j.workplaceType === "Remote" : j.isRemote === true,
      employment_type: j.employmentType ? (ASHBY_TYPES[j.employmentType] ?? j.employmentType) : null,
      department: clean(j.department),
      salary: clean(j.compensation?.compensationTierSummary, 120),
      tags: describeTags(j.descriptionPlain ?? ""),
      snippet: toSnippet(j.descriptionPlain),
      apply_url: j.jobUrl,
      description: j.descriptionPlain ?? "",
      posted_at: toDate(j.publishedAt),
    }));
}

export function fetchAts(ats: Ats, slug: string, company: string): Promise<FetchedJob[]> {
  if (ats === "greenhouse") return greenhouse(slug, company);
  if (ats === "lever") return lever(slug, company);
  return ashby(slug, company);
}

// ── Remotive ─────────────────────────────────────────────────────────────────

type RemotiveJob = {
  id: number;
  url: string;
  title: string;
  company_name: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
};

const JOB_TYPES: Record<string, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  freelance: "Freelance",
  internship: "Internship",
};

/** The free feed is small (a few dozen jobs, delayed 24h) and ignores category filters. */
export async function fetchRemotive(): Promise<FetchedJob[]> {
  const data = await getJson<{ jobs: RemotiveJob[] }>("https://remotive.com/api/remote-jobs");
  return (data.jobs ?? []).map((j) => ({
    external_id: String(j.id),
    company_name: clean(j.company_name) ?? "Unknown company",
    title: clean(j.title) ?? "Untitled role",
    location: clean(j.candidate_required_location),
    remote: true,
    employment_type: j.job_type ? (JOB_TYPES[j.job_type] ?? clean(j.job_type, 60)) : null,
    department: clean(j.category),
    salary: clean(j.salary, 120),
    tags: describeTags(toPlainText(j.description), (j.tags ?? []).slice(0, 8).map((t) => String(t).slice(0, 40))),
    snippet: toSnippet(j.description),
    // Remotive's terms: link to their page, not the employer's.
    apply_url: j.url,
    description: toPlainText(j.description),
    posted_at: toDate(j.publication_date ? `${j.publication_date}Z` : null),
  }));
}

// ── Adzuna ───────────────────────────────────────────────────────────────────

type AdzunaJob = {
  id: string;
  title: string;
  description?: string;
  redirect_url: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_time?: string;
  category?: { label?: string };
};

const ADZUNA_CURRENCY: Record<string, string> = {
  gb: "GBP", us: "USD", ca: "CAD", au: "AUD", nz: "NZD", in: "INR", za: "ZAR", sg: "SGD",
  br: "BRL", mx: "MXN", pl: "PLN", ch: "CHF",
};

/** Off until ADZUNA_APP_ID and ADZUNA_APP_KEY are set (free at developer.adzuna.com). */
export const adzunaConfigured = () => !!(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY);

export async function fetchAdzuna(): Promise<FetchedJob[]> {
  const id = process.env.ADZUNA_APP_ID!;
  const key = process.env.ADZUNA_APP_KEY!;
  const countries = (process.env.ADZUNA_COUNTRIES || "gb,us,de,it")
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z]{2}$/.test(c));
  const pages = 2; // 50 per page: up to 100 recent IT jobs per country per run.

  const out: FetchedJob[] = [];
  for (const country of countries) {
    for (let page = 1; page <= pages; page++) {
      const url =
        `https://api.adzuna.com/v1/api/jobs/${country}/search/${page}` +
        `?app_id=${enc(id)}&app_key=${enc(key)}&results_per_page=50&category=it-jobs&max_days_old=30&sort_by=date`;
      const data = await getJson<{ results?: AdzunaJob[] }>(url);
      const results = data.results ?? [];
      const currency = ADZUNA_CURRENCY[country] ?? "EUR";
      for (const j of results) {
        const predicted = String(j.salary_is_predicted ?? "0") === "1";
        let salary: string | null = null;
        if (!predicted && j.salary_min && j.salary_max) {
          const f = new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 });
          salary = j.salary_min === j.salary_max ? f.format(j.salary_min) : `${f.format(j.salary_min)}–${f.format(j.salary_max)}`;
        }
        const location = clean(j.location?.display_name);
        out.push({
          external_id: `${country}:${j.id}`,
          company_name: clean(j.company?.display_name) ?? "Unknown company",
          title: clean(j.title) ?? "Untitled role",
          location,
          remote: looksRemote(j.title, location),
          employment_type: j.contract_time ? (JOB_TYPES[j.contract_time] ?? null) : null,
          department: clean(j.category?.label),
          salary,
          tags: describeTags(j.description ?? ""),
          snippet: toSnippet(j.description),
          // Adzuna's terms: send users through their redirect link.
          apply_url: j.redirect_url,
          posted_at: toDate(j.created),
        });
      }
      if (results.length < 50) break;
    }
  }
  return out;
}
