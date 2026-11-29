/**
 * Job filters and the shapes the jobs list passes around. Shared by the server query and the
 * browser, so keep it free of server APIs.
 */

import { MODE_LABEL, REGION_LABEL, ROLE_LABEL, type Level, type Region, type Role, type WorkMode } from "./classify";
import type { Match } from "./match";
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

/** A job as the list shows it: the row, what we read from it, and how well it fits them. */
export type ListedJob = JobRow & {
  role: Role;
  level: Level | null;
  mode: WorkMode;
  match?: Match;
  /** From the insights model, once it has read the posting. */
  insight?: { summary: string | null; requirements: string[]; visa: "yes" | "no" | "unknown" } | null;
};

export const SORTS = ["match", "new"] as const;
export const POSTED = [0, 1, 7, 30] as const;

export type JobFilters = {
  q: string;
  role: Role | "";
  level: Level | null;
  region: Region | "";
  mode: WorkMode | "";
  company: string;
  posted: (typeof POSTED)[number];
  salary: boolean;
  /** Only jobs whose posting says it sponsors visas. */
  visa: boolean;
  sort: (typeof SORTS)[number];
  /** Willing to relocate: rank every location the same. */
  relocate: boolean;
  page: number;
};

export const DEFAULT_FILTERS: JobFilters = {
  q: "", role: "", level: null, region: "", mode: "", company: "", posted: 0, salary: false, visa: false, sort: "match", relocate: false, page: 0,
};

export const PAGE_SIZE = 30;

type Facet = { value: string; label: string; count: number };
export type Facets = { role: Facet[]; level: Facet[]; region: Facet[]; mode: Facet[]; company: Facet[] };

export type JobsResult = { jobs: ListedJob[]; total: number; facets: Facets; ranked: boolean };

// ── Reading search params ────────────────────────────────────────────────────

const one = (v: string | string[] | undefined | null) => (Array.isArray(v) ? v[0] : v) ?? "";

export function filtersFrom(sp: Record<string, string | string[] | undefined> | URLSearchParams): JobFilters {
  const get = (k: string) => (sp instanceof URLSearchParams ? sp.get(k) : one(sp[k])) ?? "";
  const role = get("role");
  const level = Number.parseInt(get("level"), 10);
  const region = get("region");
  const mode = get("mode") || (get("remote") === "1" ? "remote" : ""); // old links used ?remote=1
  const posted = Number.parseInt(get("posted"), 10);
  return {
    q: get("q").slice(0, 80),
    role: role in ROLE_LABEL ? (role as Role) : "",
    level: level >= 0 && level <= 4 ? (level as Level) : null,
    region: region in REGION_LABEL ? (region as Region) : "",
    mode: mode in MODE_LABEL ? (mode as WorkMode) : "",
    company: get("company").slice(0, 80),
    posted: (POSTED as readonly number[]).includes(posted) ? (posted as JobFilters["posted"]) : 0,
    salary: get("salary") === "1",
    visa: get("visa") === "1",
    sort: get("sort") === "new" ? "new" : "match",
    relocate: get("relocate") === "1",
    page: Math.max(0, Math.min(200, Number.parseInt(get("page"), 10) || 0)),
  };
}

/** The query string for some filters, leaving out defaults. */
export function filtersQuery(f: JobFilters): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.role) p.set("role", f.role);
  if (f.level !== null) p.set("level", String(f.level));
  if (f.region) p.set("region", f.region);
  if (f.mode) p.set("mode", f.mode);
  if (f.company) p.set("company", f.company);
  if (f.posted) p.set("posted", String(f.posted));
  if (f.salary) p.set("salary", "1");
  if (f.visa) p.set("visa", "1");
  if (f.sort !== "match") p.set("sort", f.sort);
  if (f.relocate) p.set("relocate", "1");
  if (f.page) p.set("page", String(f.page));
  return p.toString();
}
