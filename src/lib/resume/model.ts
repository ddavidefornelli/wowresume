/**
 * The resume the builder edits. It maps one-to-one onto Jake Ryan's resume template
 * (https://github.com/jakegut/resume): a centered header, then Education, Experience,
 * Projects and Technical Skills. Kept free of browser and server APIs.
 */

export type Header = {
  name: string;
  phone: string;
  email: string;
  location: string;
  linkedin: string; // handle, e.g. "jake-ryan"
  github: string; // handle, e.g. "jakeryan"
  website: string; // full URL or bare domain
};

export type Education = {
  id: string;
  school: string;
  location: string;
  degree: string;
  start: string;
  end: string;
};

export type Experience = {
  id: string;
  title: string;
  company: string;
  location: string;
  start: string;
  end: string;
  bullets: string[];
  source?: "github"; // filled in by an import and not edited since, so a re-import may replace it
};

export type Project = {
  id: string;
  name: string;
  tech: string; // comma separated, shown in italics after the name
  url: string;
  start: string;
  end: string;
  bullets: string[];
  source?: "github";
};

export type Skills = {
  languages: string;
  frameworks: string;
  tools: string;
  libraries: string;
};

export type Resume = {
  header: Header;
  education: Education[];
  experience: Experience[];
  projects: Project[];
  skills: Skills;
};

export const SKILL_LABELS: [keyof Skills, string][] = [
  ["languages", "Languages"],
  ["frameworks", "Frameworks"],
  ["tools", "Developer Tools"],
  ["libraries", "Libraries"],
];

export const newId = () => Math.random().toString(36).slice(2, 10);

export const emptyEducation = (): Education => ({
  id: newId(), school: "", location: "", degree: "", start: "", end: "",
});

export const emptyExperience = (): Experience => ({
  id: newId(), title: "", company: "", location: "", start: "", end: "", bullets: [],
});

export const emptyProject = (): Project => ({
  id: newId(), name: "", tech: "", url: "", start: "", end: "", bullets: [],
});

export const EMPTY_RESUME: Resume = {
  header: { name: "", phone: "", email: "", location: "", linkedin: "", github: "", website: "" },
  education: [],
  experience: [],
  projects: [],
  skills: { languages: "", frameworks: "", tools: "", libraries: "" },
};

/** "Jan 2020 – Present", or just one side when the other is blank. */
export function dateRange(start: string, end: string, dash = " – ") {
  const s = start.trim();
  const e = end.trim();
  return s && e ? `${s}${dash}${e}` : s || e;
}

/** Pulls a handle out of whatever they pasted: a full URL, "@handle", or the handle itself. */
export function handleFrom(input: string, host: "github" | "linkedin") {
  let v = input.trim();
  const re = host === "github" ? /github\.com\/([^/?#\s]+)/i : /linkedin\.com\/in\/([^/?#\s]+)/i;
  const m = v.match(re);
  if (m) v = m[1];
  v = v.replace(/^@/, "").replace(/\/+$/, "");
  return host === "github" ? v.replace(/[^a-z\d-]/gi, "").slice(0, 39) : v.replace(/[^\w\-%.]/g, "").slice(0, 100);
}

export const websiteHref = (w: string) => (/^https?:\/\//i.test(w) ? w : `https://${w}`);
export const websiteLabel = (w: string) => w.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** Adds items to a comma-separated list, skipping ones already there (case-insensitive). */
export function mergeList(list: string, add: string[]) {
  const have = list.split(",").map((s) => s.trim()).filter(Boolean);
  const seen = new Set(have.map((s) => s.toLowerCase()));
  for (const a of add) {
    const t = a.trim();
    if (t && !seen.has(t.toLowerCase())) {
      have.push(t);
      seen.add(t.toLowerCase());
    }
  }
  return have.join(", ");
}

const LANGUAGES = new Set([
  "typescript", "javascript", "python", "java", "go", "rust", "c++", "c#", "c", "ruby", "swift",
  "kotlin", "sql", "php", "scala", "dart", "elixir", "haskell", "lua", "r", "bash", "shell",
  "html", "css", "zig", "ocaml", "clojure", "julia", "objective-c", "perl",
]);
const FRAMEWORKS = new Set([
  "react", "next.js", "vue", "angular", "svelte", "node.js", "express", "django", "flask",
  "fastapi", "spring", "rails", "laravel", ".net", "flutter", "react native", "nestjs", "remix",
  "nuxt", "astro", "tailwind", "graphql",
]);

const TOOLS = new Set([
  "docker", "kubernetes", "aws", "gcp", "azure", "terraform", "postgresql", "postgres", "mysql",
  "mongodb", "redis", "sqlite", "kafka", "firebase", "supabase", "vercel", "linux", "git",
  "github actions", "pytorch", "tensorflow", "pandas", "numpy", "webassembly", "wasm", "llvm",
  "android", "ios", "electron", "webgl", "opencv", "llm", "openai", "langchain", "grpc", "nginx",
]);

/** Whether a GitHub topic or tag names a real technology (as opposed to "fun" or "hacktoberfest"). */
export const isTech = (s: string) => {
  const k = s.trim().toLowerCase();
  return LANGUAGES.has(k) || FRAMEWORKS.has(k) || TOOLS.has(k);
};

/** Sorts tool names into Jake's skill buckets. */
export function bucketSkills(items: string[]): Skills {
  const out: Record<keyof Skills, string[]> = { languages: [], frameworks: [], tools: [], libraries: [] };
  for (const raw of items) {
    const k = raw.trim().toLowerCase();
    if (!k) continue;
    if (LANGUAGES.has(k)) out.languages.push(raw.trim());
    else if (FRAMEWORKS.has(k)) out.frameworks.push(raw.trim());
    else out.tools.push(raw.trim());
  }
  return {
    languages: out.languages.join(", "),
    frameworks: out.frameworks.join(", "),
    tools: out.tools.join(", "),
    libraries: "",
  };
}

/** A first draft from the onboarding answers, used the first time someone opens the builder. */
export function resumeFromOnboarding(a: { firstName?: string; github?: string; stack?: string[] } | null): Resume {
  if (!a) return EMPTY_RESUME;
  return {
    ...EMPTY_RESUME,
    header: { ...EMPTY_RESUME.header, name: a.firstName?.trim() ?? "", github: a.github?.trim() ?? "" },
    skills: bucketSkills(a.stack ?? []),
  };
}

/** Restores a saved resume, filling in anything an older save didn't have. */
export function normalizeResume(raw: unknown): Resume | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Resume>;
  const arr = <T,>(v: unknown, fill: () => T): T[] =>
    Array.isArray(v) ? v.map((x) => ({ ...fill(), ...(x as object) })) : [];
  return {
    header: { ...EMPTY_RESUME.header, ...r.header },
    education: arr(r.education, emptyEducation),
    experience: arr(r.experience, emptyExperience),
    projects: arr(r.projects, emptyProject),
    skills: { ...EMPTY_RESUME.skills, ...r.skills },
  };
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Folds a resume read from their uploaded file into the one in the builder. Fills blank header
 * fields (and replaces a bare first name from onboarding with the full name), adds entries that
 * aren't there yet, and never overwrites something they typed.
 */
export function mergeParsed(have: Resume, parsed: Resume): Resume {
  const header = { ...have.header };
  for (const k of Object.keys(header) as (keyof Header)[]) {
    if (!header[k].trim() && parsed.header[k]) header[k] = parsed.header[k];
  }
  const p = parsed.header.name;
  if (p.includes(" ") && !have.header.name.trim().includes(" ") && (!have.header.name.trim() || sameText(p.split(" ")[0], have.header.name))) {
    header.name = p;
  }

  const education = [
    ...have.education,
    ...parsed.education.filter((e) => !have.education.some((x) => sameText(x.school, e.school) && sameText(x.degree, e.degree))),
  ];
  // Their jobs from the resume go first; a GitHub "Open Source Contributor" entry follows them.
  const experience = [
    ...parsed.experience.filter((e) => !have.experience.some((x) => sameText(x.company, e.company) && sameText(x.title, e.title))),
    ...have.experience,
  ];
  const newProjects = parsed.projects.filter((x) => !have.projects.some((y) => sameText(x.name, y.name)));
  const projects = [
    ...have.projects.filter((x) => x.source !== "github"),
    ...newProjects,
    ...have.projects.filter((x) => x.source === "github"),
  ];
  const skills: Skills = {
    languages: mergeList(have.skills.languages, parsed.skills.languages.split(", ")),
    frameworks: mergeList(have.skills.frameworks, parsed.skills.frameworks.split(", ")),
    tools: mergeList(have.skills.tools, parsed.skills.tools.split(", ")),
    libraries: mergeList(have.skills.libraries, parsed.skills.libraries.split(", ")),
  };
  return { header, education, experience, projects, skills };
}
