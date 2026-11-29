/**
 * Ranks jobs for one person by how likely they are to get hired there. It balances two things:
 *   - what they can do today, read from their resume: skills, years worked, titles held;
 *   - what they're after, from onboarding: target role, goal, places, work mode, companies, pay.
 * Pure and free of browser or server APIs. The profile is built in the browser (the resume never
 * leaves it) and only this small profile is sent with a search. It isn't stored.
 */

import { z } from "zod";
import {
  ENGINEERING, LEVEL_LABEL, ROLE_LABEL, YEARS_TAG, canonicalSkill, findSkills, levelOf, regionsOf, roleAffinity,
  roleOf, skillRole, type Level, type Region, type Role, type WorkMode,
} from "./classify";

const ROLE_VALUES = Object.keys(ROLE_LABEL) as [Role, ...Role[]];
const REGION_VALUES = ["us", "canada", "uk", "europe", "latam", "apac", "mea", "anywhere"] as const;

export const ProfileSchema = z.object({
  /** The role they're aiming for (onboarding). */
  target: z.enum(ROLE_VALUES).nullable(),
  /** Roles their resume shows they can do, with how strongly, 0–1. */
  capable: z.partialRecord(z.enum(ROLE_VALUES), z.number().min(0).max(1)).default({}),
  /** Seniority their resume supports, and years worked. */
  level: z.number().int().min(0).max(4).nullable(),
  years: z.number().min(0).max(60).nullable(),
  /** Aiming one step up (onboarding goal "level up"). */
  stretch: z.boolean().default(false),
  /** Skills and tech from their resume, canonical names first, then their own wording. */
  skills: z.array(z.string().max(40)).max(120).default([]),
  companies: z.array(z.string().max(80)).max(30).default([]),
  modes: z.array(z.enum(["remote", "hybrid", "onsite"])).max(3).default([]),
  /** Where they are, as typed: "Berlin, Germany". */
  place: z.string().max(120).default(""),
  compMin: z.number().min(0).max(5_000_000).nullable().default(null),
  /** Whether they need visa sponsorship (onboarding). */
  visa: z.enum(["no", "now", "later", ""]).default(""),
});

export type Profile = z.infer<typeof ProfileSchema>;

/** What a job needs for scoring: the row plus what classify.ts read from it. */
export type ScorableJob = {
  title: string;
  company_name: string;
  location: string | null;
  remote: boolean;
  salary: string | null;
  tags: string[];
  posted_at: string | null;
  role: Role;
  level: Level | null;
  regions: Region[];
  mode: WorkMode;
  /** What a model read from the full description, once the insights cron has run. */
  insight?: JobInsight | null;
};

export type JobInsight = {
  role: Role | null;
  level: Level | null;
  min_years: number | null;
  required_skills: string[];
  nice_skills: string[];
  visa: "yes" | "no" | "unknown";
};

export type Match = {
  /** Hireability, 0–100: how likely they'd get this job, with what they're after factored in. */
  score: number;
  reasons: string[];
  near: boolean;
  /** Each part on its own, 0–100. */
  parts: { role: number; level: number; skills: number; place: number };
  /** Skills the posting asks for that their resume shows, and the ones it doesn't. */
  have: string[];
  missing: string[];
  /** Nice-to-haves they don't show yet. */
  bonus: string[];
};

// ── Building a profile (runs in the browser) ─────────────────────────────────

type ResumeLike = {
  header?: { location?: string };
  experience?: { title?: string; start?: string; end?: string; source?: string; bullets?: string[] }[];
  projects?: { tech?: string; bullets?: string[] }[];
  skills?: Record<string, string>;
};

type AnswersLike = {
  role?: string;
  goal?: string;
  experience?: string;
  stack?: string[];
  companies?: string[];
  workModes?: string[];
  basedIn?: string;
  relocate?: boolean;
  compMin?: number | null;
  visa?: string;
};

const EXPERIENCE_LEVEL: Record<string, Level> = { intern: 0, new_grad: 1, "1_2": 1, "3_5": 2, "6_9": 3, "10_plus": 4 };
const EXPERIENCE_YEARS: Record<string, number> = { intern: 0, new_grad: 0, "1_2": 1.5, "3_5": 4, "6_9": 7, "10_plus": 11 };

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

/** "Jan 2020", "2020", "01/2020", "Present" → months since year 0, or null. */
function monthIndex(s: string | undefined, now: Date): number | null {
  const t = (s ?? "").trim().toLowerCase();
  if (!t) return null;
  if (/present|current|now|today/.test(t)) return now.getFullYear() * 12 + now.getMonth();
  const year = t.match(/\b(19|20)\d{2}\b/);
  if (!year) return null;
  const y = Number.parseInt(year[0], 10);
  const name = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)/);
  const num = t.match(/\b(0?[1-9]|1[0-2])\s*[/.-]\s*(19|20)\d{2}\b/);
  const m = name ? MONTHS[name[1]] : num ? Number.parseInt(num[1], 10) - 1 : 0;
  return y * 12 + m;
}

/** Years of work in their experience section, overlapping jobs counted once. */
export function yearsWorked(experience: ResumeLike["experience"], now = new Date()): number | null {
  const spans: [number, number][] = [];
  for (const e of experience ?? []) {
    if (e.source === "github") continue; // the "open source contributor" entry from a GitHub import
    const a = monthIndex(e.start, now);
    const b = monthIndex(e.end, now) ?? (a !== null && !e.end?.trim() ? a + 6 : null);
    if (a !== null && b !== null && b >= a) spans.push([a, b]);
  }
  if (!spans.length) return null;
  spans.sort((x, y) => x[0] - y[0]);
  let total = 0;
  let [s, e] = spans[0];
  for (const [a, b] of spans.slice(1)) {
    if (a <= e) e = Math.max(e, b);
    else {
      total += e - s;
      [s, e] = [a, b];
    }
  }
  total += e - s;
  return Math.round((total / 12) * 10) / 10;
}

const levelFromYears = (y: number): Level => (y < 0.5 ? 1 : y < 2.5 ? 1 : y < 5 ? 2 : y < 8 ? 3 : 4);

export function buildProfile(resume: ResumeLike | null, answers: AnswersLike | null, now = new Date()): Profile {
  const titles = (resume?.experience ?? []).filter((e) => e.source !== "github").map((e) => e.title ?? "").filter(Boolean);

  // Skills: their skills section, project tech, then what they picked in onboarding.
  const raw = [
    ...Object.values(resume?.skills ?? {}).flatMap((s) => (s ?? "").split(",")),
    ...(resume?.projects ?? []).flatMap((p) => (p.tech ?? "").split(",")),
    ...(answers?.stack ?? []),
  ];
  const skills = [...new Set(raw.map(canonicalSkill).filter((s): s is string => !!s))];
  // Also catch tech named in titles ("iOS Engineer") and in what they wrote about their work.
  const prose = [
    ...titles,
    ...(resume?.experience ?? []).flatMap((e) => e.bullets ?? []),
    ...(resume?.projects ?? []).flatMap((p) => p.bullets ?? []),
  ].join(" \n ");
  for (const s of findSkills(prose)) if (!skills.includes(s)) skills.push(s);
  const canonCount = skills.length;
  // Their own wording too ("distributed systems", "A/B testing"), to match what postings ask for.
  for (const r of raw) {
    const t = r.trim().slice(0, 40);
    if (t.length >= 2 && !skills.some((s) => s.toLowerCase() === t.toLowerCase())) skills.push(t);
  }

  // Roles they can do: titles they've held count fully, skills lean towards a role.
  const capable: Partial<Record<Role, number>> = {};
  titles.forEach((t, i) => {
    const r = roleOf(t);
    if (r !== "other") capable[r] = Math.max(capable[r] ?? 0, i === 0 ? 1 : 0.85);
  });
  const lean: Partial<Record<Role, number>> = {};
  for (const s of skills.slice(0, canonCount)) {
    const r = skillRole(s);
    if (r) lean[r] = (lean[r] ?? 0) + 1;
  }
  for (const [r, n] of Object.entries(lean) as [Role, number][]) {
    capable[r] = Math.max(capable[r] ?? 0, Math.min(0.75, 0.25 + n * 0.15));
  }
  // Anyone who codes for a living can do general software roles.
  const engineer = Object.keys(capable).some((r) => ENGINEERING.has(r as Role) && r !== "em");
  if (engineer) capable.software = Math.max(capable.software ?? 0, 0.8);

  // Level: years on the resume, raised by the most senior title they've held.
  const years = yearsWorked(resume?.experience, now) ?? (answers?.experience ? EXPERIENCE_YEARS[answers.experience] : null) ?? null;
  const fromTitles = titles.map((t) => levelOf(t)).filter((l): l is Level => l !== null && l > 0);
  let level: Level | null = years !== null ? levelFromYears(years) : null;
  if (fromTitles.length) level = Math.max(level ?? 0, ...fromTitles) as Level;
  if (answers?.experience && EXPERIENCE_LEVEL[answers.experience] !== undefined) {
    // Their own answer counts when the resume says little.
    level ??= EXPERIENCE_LEVEL[answers.experience];
    if (EXPERIENCE_LEVEL[answers.experience] === 0) level = 0;
  }

  const target = answers?.role && answers.role in ROLE_LABEL ? (answers.role as Role) : null;
  return {
    target,
    capable,
    level,
    years,
    stretch: answers?.goal === "level_up",
    skills: skills.slice(0, 120),
    companies: (answers?.companies ?? []).slice(0, 30),
    modes: (answers?.workModes ?? []).filter((m): m is WorkMode => m === "remote" || m === "hybrid" || m === "onsite"),
    place: (resume?.header?.location?.trim() || answers?.basedIn?.trim() || "").slice(0, 120),
    compMin: answers?.compMin ?? null,
    visa: answers?.visa === "no" || answers?.visa === "now" || answers?.visa === "later" ? answers.visa : "",
  };
}

/** Whether a profile has enough in it to rank by. */
export const hasSignal = (p: Profile) =>
  Boolean(p.target || Object.keys(p.capable).length || p.skills.length || p.level !== null);

// ── Places ───────────────────────────────────────────────────────────────────

export type Place = { city: string; area: string[]; regions: Region[] };

const normal = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** "San Francisco, CA, USA" → city "san francisco", area ["ca", "usa"], regions ["us"]. */
export function parsePlace(text: string): Place | null {
  const t = text.trim();
  if (!t) return null;
  const parts = normal(t).split(/[,•|/]| - /).map((s) => s.trim()).filter(Boolean);
  return { city: parts[0] ?? "", area: parts.slice(1).filter((p) => p.length >= 2), regions: regionsOf(t) };
}

const mentions = (hay: string, needle: string) =>
  needle.length >= 2 && new RegExp(`(^|[^a-z])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(hay);

/** How reachable a job's location is from where they are, 0–1. */
export function placeFit(job: Pick<ScorableJob, "location" | "regions" | "mode">, place: Place | null): { fit: number; near: boolean } {
  if (!place) return { fit: 0.6, near: false };
  const loc = normal(job.location ?? "");
  const sameRegion = job.regions.some((r) => place.regions.includes(r));
  if (job.mode === "remote") {
    // Remote roles are often limited to a country or region.
    if (!job.regions.length || job.regions.includes("anywhere")) return { fit: 0.9, near: false };
    if (place.area.some((a) => mentions(loc, a)) || (place.city && mentions(loc, place.city))) return { fit: 1, near: true };
    return { fit: sameRegion || !place.regions.length ? 0.85 : 0.25, near: false };
  }
  if (place.city && mentions(loc, place.city)) return { fit: 1, near: true };
  if (place.area.some((a) => mentions(loc, a))) return { fit: 0.8, near: true };
  if (sameRegion) return { fit: 0.5, near: false };
  return { fit: place.regions.length ? 0.08 : 0.5, near: false };
}

// ── Scoring ──────────────────────────────────────────────────────────────────

/** "$120K – $180K", "$150,000—$200,000/yr" → the top of the range in whole units, or null. */
export function salaryTop(s: string | null): number | null {
  if (!s) return null;
  const nums = [...s.matchAll(/(\d[\d,.]*)\s*([kK])?/g)]
    .map((m) => Number.parseFloat(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1))
    .filter((n) => n >= 1000);
  return nums.length ? Math.max(...nums) : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, "");

/** Whether their skills cover one a posting names: same name, same canonical tech, or close wording. */
export function hasSkill(mine: Set<string>, skill: string): boolean {
  const k = norm(skill);
  if (!k) return false;
  if (mine.has(k)) return true;
  const c = canonicalSkill(skill);
  if (c && mine.has(norm(c))) return true;
  // "Kubernetes (EKS)" vs "Kubernetes", "distributed systems design" vs "distributed systems".
  for (const m of mine) if (m.length >= 5 && (k.includes(m) || (k.length >= 5 && m.includes(k)))) return true;
  return false;
}

export type ScoreOptions = { place: Place | null; relocate: boolean; now: number };

/**
 * Hireability, 0–100. Weights: role 30, level 25, skills 25, place and work mode 20, plus small
 * boosts for companies on their list and fresh postings. Role fit blends what they're aiming for
 * (60%) with what their resume shows they can do (40%), so a stretch is possible but not a leap.
 * When the insights cron has read the posting, its required skills, years and level are used;
 * otherwise what we can read from the title and tags.
 */
export function scoreJob(job: ScorableJob, p: Profile, o: ScoreOptions): Match {
  const reasons: string[] = [];
  const ins = job.insight ?? null;
  const jobRole = ins?.role ?? job.role;
  const jobLevel = ins?.level ?? job.level;

  // Role: aim vs ability.
  const aim = p.target ? roleAffinity(p.target, jobRole) : null;
  let can = 0;
  for (const [r, w] of Object.entries(p.capable) as [Role, number][]) can = Math.max(can, w * roleAffinity(r, jobRole));
  const hasCan = Object.keys(p.capable).length > 0;
  const role = aim !== null && hasCan ? 0.6 * aim + 0.4 * can : (aim ?? (hasCan ? can : 0.5));
  if (aim === 1 && p.target) reasons.push(ROLE_LABEL[p.target]);
  else if (can >= 0.8 && jobRole !== "software" && jobRole !== "other") reasons.push(`You've done ${ROLE_LABEL[jobRole].toLowerCase()}`);

  // Level: what their resume supports, one step up if they're going for a promotion.
  let level = 0.6;
  const tagYears = job.tags.map((t) => t.match(YEARS_TAG)).find(Boolean);
  const years = ins?.min_years ?? (tagYears ? Number.parseInt(tagYears[1], 10) : null);
  if (p.level !== null) {
    const jl = jobLevel ?? (years !== null ? levelFromYears(years) : null);
    if (jl === null) level = 0.7;
    else {
      const d = jl - p.level;
      level = d === 0 ? 1 : d === 1 ? (p.stretch ? 0.9 : 0.55) : d === -1 ? (p.stretch ? 0.35 : 0.6) : d >= 2 ? 0.05 : 0.2;
      if (d === 0 && jobLevel !== null) reasons.push("Your level");
      if (d === 1 && p.stretch) reasons.push("A step up");
    }
  }
  if (years !== null && p.years !== null) {
    if (p.years + 0.5 >= years) level = Math.min(1, level + 0.1);
    else if (p.years + 1.5 < years) {
      level *= 0.35;
      reasons.push(`Asks ${years}+ yrs`);
    }
  }

  // Skills: overlap with what the posting asks for. Required ones count fully, nice-to-haves half.
  let skills = 0.5;
  const mine = new Set(p.skills.map(norm).filter(Boolean));
  const required = ins?.required_skills.length
    ? ins.required_skills
    : [...new Set([...findSkills(job.title), ...job.tags.filter((t) => !YEARS_TAG.test(t))].map((t) => canonicalSkill(t)).filter((t): t is string => !!t))];
  const nice = ins?.nice_skills ?? [];
  const have = required.filter((s) => hasSkill(mine, s));
  // Feed tags are noisy, so only a posting the model has read gets a list of gaps.
  const missing = ins?.required_skills.length ? required.filter((s) => !hasSkill(mine, s)) : [];
  const bonus = nice.filter((s) => !hasSkill(mine, s));
  if (required.length && mine.size) {
    // The first few required skills matter most; long lists trail off into wishes.
    const weight = (i: number) => (i < 4 ? 1 : i < 8 ? 0.6 : 0.3);
    if (!ins?.required_skills.length) {
      // Without the model's read, tags only say what the posting mentions: a hit helps, a miss says little.
      skills = Math.min(1, 0.4 + have.length * 0.2);
    }
    let got = 0;
    let all = 0;
    required.forEach((s, i) => {
      all += weight(i);
      if (hasSkill(mine, s)) got += weight(i);
    });
    const niceGot = nice.filter((s) => hasSkill(mine, s)).length;
    if (ins?.required_skills.length) skills = Math.min(1, got / all + Math.min(0.15, niceGot * 0.05));
    const titleTech = findSkills(job.title);
    if (titleTech.length && !titleTech.some((s) => hasSkill(mine, s))) skills *= 0.3;
    if (have.length) reasons.push(have.slice(0, 3).join(", "));
  }

  // Place and work mode. Willing to relocate: anywhere is fine, so location doesn't count.
  let place = 0.7;
  let near = false;
  if (!o.relocate) {
    const f = placeFit(job, o.place);
    place = f.fit;
    near = f.near;
    if (near && job.mode !== "remote") reasons.push("Near you");
  }
  if (p.modes.length && !p.modes.includes(job.mode)) place *= job.mode === "remote" ? 0.85 : 0.5;
  else if (p.modes.length && job.mode === "remote") reasons.push("Remote");
  const top = salaryTop(job.salary);
  if (p.compMin && top !== null && top < p.compMin) place *= 0.6;

  let score = 30 * role + 25 * level + 25 * skills + 20 * place;
  if (p.companies.some((c) => norm(c) === norm(job.company_name))) {
    score += 8;
    reasons.unshift("On your list");
  }
  if (job.posted_at) {
    const days = (o.now - Date.parse(job.posted_at)) / 86_400_000;
    if (days < 7) score += 3;
    else if (days > 60) score -= 3;
  }
  // Visa: a posting that won't sponsor is out of reach for someone who needs it, unless it's remote.
  if (p.visa === "now" && ins?.visa === "no" && job.mode !== "remote" && !near) {
    score *= 0.4;
    reasons.push("No visa sponsorship");
  } else if ((p.visa === "now" || p.visa === "later") && ins?.visa === "yes") {
    score += 4;
    reasons.push("Sponsors visas");
  }
  // A role far outside what they do (an engineer looking at sales) shouldn't climb on location alone.
  if (role < 0.2) score = Math.min(score, 30);

  const pct = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 100);
  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: [...new Set(reasons)].slice(0, 4),
    near,
    parts: { role: pct(role), level: pct(level), skills: pct(skills), place: pct(place) },
    have: have.slice(0, 12),
    missing: missing.slice(0, 12),
    bonus: bonus.slice(0, 8),
  };
}

export const levelLabel = (l: number | null) => (l === null ? null : LEVEL_LABEL[l]);
export { REGION_VALUES };
