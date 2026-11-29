"use client";

import posthog from "posthog-js";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { importGithub } from "@/lib/resume/github";
import type { GithubAnalysis } from "@/lib/resume/github-evidence";
import {
  EMPTY_RESUME, SKILL_LABELS, bucketSkills, emptyEducation, emptyExperience, emptyProject, handleFrom,
  mergeList, mergeParsed, normalizeResume, resumeFromOnboarding,
  type Resume, type Skills,
} from "@/lib/resume/model";
import { ResumePreview } from "./preview";

const STORAGE_KEY = "wowresume:resume";
const ONBOARDING_KEY = "wowresume:onboarding";
/** Which onboarding upload was already filled in or turned down, so the offer doesn't come back. */
const IMPORT_KEY = "wowresume:resume-import";

type Upload = { text: string; filename: string; key: string };

/** The resume they uploaded during onboarding, unless they've already used or declined it. */
function loadUpload(): Upload | null {
  try {
    const a = JSON.parse(localStorage.getItem(ONBOARDING_KEY) ?? "null")?.answers;
    const text = typeof a?.resumeText === "string" ? a.resumeText : "";
    if (!text.trim()) return null;
    const filename = typeof a?.resumeFilename === "string" && a.resumeFilename ? a.resumeFilename : "your resume";
    const key = `${filename}:${text.length}`;
    return localStorage.getItem(IMPORT_KEY) === key ? null : { text, filename, key };
  } catch {
    return null;
  }
}

function markUpload(key: string) {
  try {
    localStorage.setItem(IMPORT_KEY, key);
  } catch {
    // Storage blocked: the offer just shows again next time.
  }
}

function load(): Resume {
  try {
    const saved = normalizeResume(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
    if (saved) return saved;
    const onboarding = JSON.parse(localStorage.getItem(ONBOARDING_KEY) ?? "null");
    return resumeFromOnboarding(onboarding?.answers ?? null);
  } catch {
    return EMPTY_RESUME;
  }
}

/** Set once this browser's resume first had real content, so `resume_created` fires only once. */
const CREATED_KEY = "wowresume:resume-created";
/** Set once per tab session, so `resume_edited` counts sessions they worked in, not keystrokes. */
const EDITED_KEY = "wowresume:resume-edited";

/** A name plus at least one filled-in section: the point where it counts as a CV they made. */
const hasContent = (r: Resume) =>
  Boolean(r.header.name.trim()) &&
  (r.experience.length > 0 || r.projects.length > 0 || r.education.length > 0 || skillItems(r.skills).length > 0);

/** Section counts only. Never send resume text to analytics. */
const shape = (r: Resume) => ({
  experience: r.experience.length,
  projects: r.projects.length,
  education: r.education.length,
  skills: skillItems(r.skills).length,
});

/** Sets a storage flag and says whether it was newly set. Storage blocked → false, so nothing double-counts. */
function firstTime(store: () => Storage, key: string) {
  try {
    if (store().getItem(key)) return false;
    store().setItem(key, new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}

function save(r: Resume) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(r));
  } catch {
    // Private mode or storage full: the builder still works, it just won't remember.
  }
}

const mergeSkills = (have: Skills, add: string[]): Skills => {
  const b = bucketSkills(add);
  return {
    languages: mergeList(have.languages, b.languages.split(", ")),
    frameworks: mergeList(have.frameworks, b.frameworks.split(", ")),
    tools: mergeList(have.tools, b.tools.split(", ")),
    libraries: have.libraries,
  };
};

/**
 * The deep GitHub analysis: reads their repos, file trees, live sites and own commits on the server
 * and writes the projects, contributions and skills from that. On failure, says why, so the quick
 * import isn't left on the resume without a word.
 */
async function analyzeGithub(login: string): Promise<{ result: GithubAnalysis } | { error: string }> {
  try {
    const res = await fetch("/api/resume/github", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login }),
    });
    if (res.ok) return { result: (await res.json()) as GithubAnalysis };
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    if (res.status === 429) return { error: "GitHub is limiting requests right now, so we couldn't read your code yet." };
    if (res.status === 503) return { error: "Writing from your code isn't available right now." };
    return { error: body?.error ?? "We couldn't read your code this time." };
  } catch {
    return { error: "We couldn't reach the server to read your code." };
  }
}

/** The GitHub username whose projects were last written from their code, so a reload doesn't redo it. */
const ANALYZED_KEY = "wowresume:github-analyzed";
const readAnalyzed = () => {
  try {
    return localStorage.getItem(ANALYZED_KEY) ?? "";
  } catch {
    return "";
  }
};
const markAnalyzed = (login: string) => {
  try {
    localStorage.setItem(ANALYZED_KEY, login.toLowerCase());
  } catch {
    // Storage blocked: the next visit just analyzes again.
  }
};

const skillItems = (s: Skills) =>
  [s.languages, s.frameworks, s.tools, s.libraries].flatMap((l) => l.split(",").map((x) => x.trim()).filter(Boolean));

/** Takes back skills an earlier import added, e.g. after they correct a mistyped username. */
const withoutSkills = (have: Skills, drop: string[]): Skills => {
  const gone = new Set(drop.map((d) => d.toLowerCase()));
  const strip = (list: string) => list.split(",").map((x) => x.trim()).filter((x) => x && !gone.has(x.toLowerCase())).join(", ");
  return { languages: strip(have.languages), frameworks: strip(have.frameworks), tools: strip(have.tools), libraries: have.libraries };
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Rendered on the client only (see client.tsx), so it can read localStorage while initializing. */
export function Builder() {
  const [r, setR] = useState<Resume>(load);
  const [view, setView] = useState<"edit" | "preview">("edit");
  // While the GitHub analysis runs: the repo names being read, for the Projects overlay.
  const [analyzing, setAnalyzing] = useState<string[] | null>(null);
  const [upload] = useState(loadUpload);
  // Bumped when their resume brings a GitHub username, so the GitHub card picks it up and imports.
  const [ghSeed, setGhSeed] = useState(0);

  useEffect(() => save(r), [r]);
  useEffect(() => {
    posthog.capture("resume_builder_opened");
  }, []);

  // The resume as it was restored, so loading it isn't counted as an edit.
  const restored = useRef(r);
  useEffect(() => {
    if (hasContent(r) && firstTime(() => localStorage, CREATED_KEY)) {
      posthog.capture("resume_created", shape(r));
    }
    if (r !== restored.current && firstTime(() => sessionStorage, EDITED_KEY)) {
      posthog.capture("resume_edited", shape(r));
    }
  }, [r]);

  const setHeader = (k: keyof Resume["header"], v: string) => setR((p) => ({ ...p, header: { ...p.header, [k]: v } }));

  const fileBase = (r.header.name.trim() || "resume").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const printPdf = () => {
    posthog.capture("resume_exported", { format: "pdf" });
    const title = document.title;
    document.title = `${fileBase}-resume`; // becomes the suggested PDF file name
    window.print();
    document.title = title;
  };

  return (
    // ph-no-capture: autocapture and session replay skip the builder, so resume content never reaches analytics.
    <div className="ph-no-capture flex flex-1 flex-col text-[#ededed] print:block">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-[#161616] bg-[#0a0a0a]/90 px-4 backdrop-blur sm:px-6 print:hidden">
        <span className="text-[15px] font-semibold tracking-[-0.03em]">Resume</span>
        <span className="hidden items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.2em] text-[#555] sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" aria-hidden="true" />
          Saved on this device
        </span>
        <div className="ml-auto flex items-center gap-2">
          <a
            href="/jobs"
            className="hidden h-9 items-center whitespace-nowrap rounded-full border border-[#262626] px-4 text-sm font-medium text-[#cfcfcf] transition-colors hover:border-[#444] hover:text-white sm:flex"
          >
            Find jobs
          </a>
          <button
            type="button"
            onClick={printPdf}
            className="h-9 whitespace-nowrap rounded-full bg-[#4ade80] px-4 text-sm font-semibold text-[#0a0a0a] transition-colors hover:bg-[#6ee7a0]"
          >
            Save PDF
          </button>
        </div>
      </header>

      {/* On small screens edit and preview are tabs; side by side from lg up. */}
      <div className="sticky top-14 z-10 flex gap-1 border-b border-[#161616] bg-[#0a0a0a] p-2 lg:hidden print:hidden">
        {(["edit", "preview"] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={`h-9 flex-1 rounded-lg text-sm font-medium capitalize ${view === v ? "bg-[#1a1a1a] text-white" : "text-[#8a8a8a]"}`}
          >
            {v}
          </button>
        ))}
      </div>

      <div className="mx-auto grid w-full max-w-[1500px] flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)] print:block">
        <main className={`${view === "edit" ? "block" : "hidden"} border-[#161616] px-4 pb-24 pt-8 sm:px-6 lg:block lg:border-r print:hidden`}>
          <h1 className="text-3xl font-semibold leading-[1.1] tracking-[-0.04em] sm:text-[34px]">Build your resume.</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#8a8a8a]">
            Fill in the boxes and watch it typeset live in Jake&apos;s LaTeX template. Type your GitHub
            username and we write your projects from your code.
          </p>

          {upload && (
            <FromResume
              upload={upload}
              onParsed={(parsed) => {
                const addsGithub = !r.header.github && Boolean(parsed.header.github);
                setR((p) => mergeParsed(p, parsed));
                if (addsGithub) setGhSeed((n) => n + 1);
              }}
            />
          )}

          <Imports key={ghSeed} r={r} setR={setR} onAnalyzing={setAnalyzing} />

          <Card title="You">
            <Grid>
              <Field label="Full name" value={r.header.name} onChange={(v) => setHeader("name", v)} autoComplete="name" wide />
              <Field label="Email" value={r.header.email} onChange={(v) => setHeader("email", v)} autoComplete="email" type="email" />
              <Field label="Phone" value={r.header.phone} onChange={(v) => setHeader("phone", v)} autoComplete="tel" type="tel" />
              <Field label="Location" value={r.header.location} onChange={(v) => setHeader("location", v)} placeholder="Optional, e.g. Milan, Italy" />
              <Field label="Website" value={r.header.website} onChange={(v) => setHeader("website", v)} placeholder="Optional, e.g. jane.dev" />
              <Field
                label="LinkedIn"
                value={r.header.linkedin}
                onChange={(v) => setHeader("linkedin", handleFrom(v, "linkedin"))}
                placeholder="Optional, your profile link"
                wide
              />
            </Grid>
          </Card>

          <ListCard
            title="Education"
            items={r.education}
            onChange={(education) => setR((p) => ({ ...p, education }))}
            make={emptyEducation}
            addLabel="Add school"
            heading={(e) => e.school || e.degree}
            render={(e, set) => (
              <Grid>
                <Field label="School" value={e.school} onChange={(v) => set({ school: v })} wide />
                <Field label="Degree" value={e.degree} onChange={(v) => set({ degree: v })} placeholder="e.g. B.S. in Computer Science" wide />
                <Field label="Location" value={e.location} onChange={(v) => set({ location: v })} />
                <Dates start={e.start} end={e.end} set={set} />
              </Grid>
            )}
          />

          <ListCard
            title="Experience"
            items={r.experience}
            onChange={(experience) => setR((p) => ({ ...p, experience }))}
            make={emptyExperience}
            addLabel="Add a job"
            heading={(e) => [e.title, e.company].filter(Boolean).join(" · ")}
            render={(e, set) => (
              <>
                <Grid>
                  <Field label="Job title" value={e.title} onChange={(v) => set({ title: v })} />
                  <Field label="Company" value={e.company} onChange={(v) => set({ company: v })} />
                  <Field label="Location" value={e.location} onChange={(v) => set({ location: v })} />
                  <Dates start={e.start} end={e.end} set={set} />
                </Grid>
                <BulletsField value={e.bullets} onChange={(bullets) => set({ bullets })} />
              </>
            )}
          />

          <ListCard
            title="Projects"
            busy={analyzing && <ReadingCode names={analyzing} />}
            items={r.projects}
            onChange={(projects) => setR((p) => ({ ...p, projects }))}
            make={emptyProject}
            addLabel="Add a project"
            heading={(p) => p.name}
            render={(p, set) => (
              <>
                <Grid>
                  <Field label="Project name" value={p.name} onChange={(v) => set({ name: v })} />
                  <Field label="Link" value={p.url} onChange={(v) => set({ url: v })} placeholder="Optional" />
                  <Field label="Tech used" value={p.tech} onChange={(v) => set({ tech: v })} placeholder="e.g. React, Go, PostgreSQL" wide />
                  <Dates start={p.start} end={p.end} set={set} />
                </Grid>
                <BulletsField value={p.bullets} onChange={(bullets) => set({ bullets })} />
              </>
            )}
          />

          <Card title="Technical skills">
            <div className="space-y-3">
              {SKILL_LABELS.map(([k, label]) => (
                <Field
                  key={k}
                  label={label}
                  value={r.skills[k]}
                  onChange={(v) => setR((p) => ({ ...p, skills: { ...p.skills, [k]: v } }))}
                  placeholder="Separate with commas"
                />
              ))}
            </div>
          </Card>

          <div className="mt-10 flex items-center justify-between text-sm">
            <span className="text-[#555]">Saved on this device as you type.</span>
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Clear everything and start over? This can't be undone.")) setR(EMPTY_RESUME);
              }}
              className="text-[#8a8a8a] underline underline-offset-4 hover:text-[#f87171]"
            >
              Start over
            </button>
          </div>
        </main>

        <aside className={`${view === "preview" ? "block" : "hidden"} bg-[#111] px-4 py-6 sm:px-8 lg:block print:block print:bg-white print:p-0`}>
          <div className="sticky top-[88px] lg:top-20 print:static">
            <div className="mx-auto max-w-[816px] print:max-w-none">
              <ResumePreview r={r} analyzing={analyzing} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ---------- imports ---------- */

/** Has the resume they uploaded during onboarding read into the boxes, once they say so. */
function FromResume({ upload, onParsed }: { upload: Upload; onParsed: (r: Resume) => void }) {
  const [status, setStatus] = useState<{ state: "idle" | "loading" | "done" | "error" | "hidden"; text: string }>({ state: "idle", text: "" });

  const fill = async () => {
    setStatus({ state: "loading", text: `Reading ${upload.filename}… about 20 seconds.` });
    posthog.capture("resume_import_started", { source: "resume" });
    try {
      const res = await fetch("/api/resume/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: upload.text }),
      });
      const body = (await res.json().catch(() => null)) as (Resume & { error?: string }) | null;
      if (!res.ok || !body || body.error) throw new Error(body?.error || "We couldn't read your resume right now.");
      const parsed = normalizeResume(body);
      if (!parsed) throw new Error("We couldn't read your resume right now.");
      onParsed(parsed);
      markUpload(upload.key);
      const n = parsed.experience.length + parsed.education.length + parsed.projects.length;
      posthog.capture("resume_imported", {
        source: "resume",
        experience: parsed.experience.length,
        education: parsed.education.length,
        projects: parsed.projects.length,
      });
      setStatus({
        state: "done",
        text: n
          ? `Filled in ${n} entr${n === 1 ? "y" : "ies"} from ${upload.filename}. Check each section below and tweak anything we got wrong.`
          : `We couldn't find sections in ${upload.filename}. Fill in the boxes below instead.`,
      });
    } catch (e) {
      setStatus({ state: "error", text: e instanceof Error ? e.message : "We couldn't read your resume right now." });
    }
  };

  if (status.state === "hidden") return null;

  return (
    <Card title="Start from your resume" accent>
      {status.state === "done" ? (
        <p role="status" className="flex gap-2 text-sm text-[#a7f3c4]">
          <span aria-hidden="true">✓</span>
          {status.text}
        </p>
      ) : (
        <>
          <p className="text-[15px] text-[#d4d4d4]">
            You uploaded <span className="font-medium text-white">{upload.filename}</span>. We can sort it into these boxes for you.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={fill}
              disabled={status.state === "loading"}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#4ade80] px-5 text-sm font-semibold text-[#0a0a0a] transition-colors hover:bg-[#6ee7a0] disabled:opacity-60"
            >
              {status.state === "loading" && <Spinner dark />}
              {status.state === "loading" ? "Reading…" : status.state === "error" ? "Try again" : "Fill from my resume"}
            </button>
            {status.state !== "loading" && (
              <button
                type="button"
                onClick={() => {
                  markUpload(upload.key);
                  posthog.capture("resume_import_declined", { source: "resume" });
                  setStatus({ state: "hidden", text: "" });
                }}
                className="text-sm text-[#8a8a8a] underline underline-offset-4 hover:text-white"
              >
                Not now
              </button>
            )}
          </div>
          <p role="status" className={`mt-3 text-xs ${status.state === "error" ? "text-[#fca5a5]" : "text-[#666]"}`}>
            {status.text ||
              "To do this we send the text of your resume to an AI model through OpenRouter. We don't store it."}
          </p>
        </>
      )}
    </Card>
  );
}

function Imports({ r, setR, onAnalyzing }: {
  r: Resume;
  setR: (f: (p: Resume) => Resume) => void;
  onAnalyzing: (names: string[] | null) => void;
}) {
  const [gh, setGh] = useState(r.header.github);
  const [ghStatus, setGhStatus] = useState<{ state: "idle" | "loading" | "done" | "error"; text: string }>({ state: "idle", text: "" });
  // The username whose analysis failed while its quick draft shows: offer to try again.
  const [failed, setFailed] = useState("");

  // The username whose repos are on the resume now. Starts as the saved one if its items are still there,
  // so reopening the builder doesn't import again, but a username carried over from onboarding does.
  const imported = useRef(
    r.projects.some((p) => p.source === "github") || r.experience.some((e) => e.source === "github") ? r.header.github : "",
  );
  const request = useRef(0);
  // What the last lookup put in the header and skills, so the next one can take it back out.
  const lastImport = useRef<{ name: string; languages: string[] }>({ name: "", languages: [] });

  const onGhChange = (v: string) => {
    const login = handleFrom(v, "github");
    setGh(login);
    if (login || !imported.current) return;
    // Cleared the field: take their GitHub off the resume.
    imported.current = "";
    request.current++;
    setGhStatus({ state: "idle", text: "" });
    onAnalyzing(null);
    setR((p) => ({
      ...p,
      header: { ...p.header, github: "" },
      projects: p.projects.filter((x) => x.source !== "github"),
      experience: p.experience.filter((x) => x.source !== "github"),
    }));
  };

  /**
   * The full analysis of their repos and commits, replacing the quick import's draft entries.
   * `lead` is what to say before the progress text; `names` the repos shown while it reads.
   */
  const writeFromCode = useCallback(
    async (login: string, id: number, lead: string, names: string[]) => {
      setFailed("");
      setGhStatus({ state: "loading", text: `${lead} Now reading your code and commits to write it properly (about 30 seconds)…`.trim() });
      onAnalyzing(names);
      const deep = await analyzeGithub(login);
      if (id !== request.current) return;
      onAnalyzing(null);
      if ("error" in deep) {
        setFailed(login);
        setGhStatus({ state: "error", text: `${deep.error} Your projects show a short draft for now.` });
        posthog.capture("resume_github_analysis_failed", { error: deep.error });
        return;
      }
      const result = deep.result;
      markAnalyzed(login);
      const quick = lastImport.current.languages;
      lastImport.current = { name: lastImport.current.name, languages: [...quick, ...skillItems(result.skills)] };
      setR((p) => {
        // Swap the quick import for the analysis, leaving anything they've already edited alone.
        const projects = p.projects.filter((x) => x.source !== "github");
        const experience = p.experience.filter((x) => x.source !== "github");
        const kept = withoutSkills(p.skills, quick);
        return {
          ...p,
          projects: [...projects, ...result.projects.filter((x) => !projects.some((y) => same(x.name, y.name)))],
          experience: result.contributions ? [...experience, result.contributions] : experience,
          skills: {
            languages: mergeList(kept.languages, result.skills.languages.split(", ")),
            frameworks: mergeList(kept.frameworks, result.skills.frameworks.split(", ")),
            tools: mergeList(kept.tools, result.skills.tools.split(", ")),
            libraries: mergeList(kept.libraries, result.skills.libraries.split(", ")),
          },
        };
      });
      posthog.capture("resume_github_analyzed", { projects: result.projects.length, contributions: Boolean(result.contributions) });
      setGhStatus({
        state: "done",
        text: `Wrote ${result.projects.length} project${result.projects.length === 1 ? "" : "s"}${result.contributions ? " and your open-source work" : ""} from your code and commits. Dates are from your own commits.`,
      });
    },
    [setR, onAnalyzing],
  );

  // Their GitHub projects are still the quick draft from an earlier visit (the analysis failed or
  // never finished): write them properly now, once.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const login = imported.current;
    const drafts = r.projects.filter((p) => p.source === "github");
    if (!login || !drafts.length || readAnalyzed() === login.toLowerCase()) return;
    void writeFromCode(login, request.current, "", drafts.map((p) => p.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Typing the username is all it takes: once they pause, we look it up and fill the resume.
  useEffect(() => {
    const login = handleFrom(gh, "github");
    if (login.toLowerCase() === imported.current.toLowerCase()) return;
    const id = ++request.current;

    if (!login) return;

    const t = window.setTimeout(async () => {
      setGhStatus({ state: "loading", text: `Looking up github.com/${login}…` });
      onAnalyzing(null);
      try {
        const g = await importGithub(login);
        if (id !== request.current) return; // they kept typing; a newer lookup wins
        imported.current = g.login;
        const prev = lastImport.current;
        lastImport.current = { name: g.name, languages: g.languages };
        setR((p) => {
          // Swap out what an earlier lookup added, but never touch entries they wrote or edited.
          const projects = p.projects.filter((x) => x.source !== "github");
          const experience = p.experience.filter((x) => x.source !== "github");
          const keepName = p.header.name.trim().includes(" ") && !same(p.header.name, prev.name);
          return {
            ...p,
            header: {
              ...p.header,
              github: g.login,
              name: keepName || !g.name ? p.header.name : g.name,
              website: p.header.website || g.website,
            },
            projects: [...projects, ...g.projects.filter((x) => !projects.some((y) => same(x.name, y.name)))],
            experience: g.contributions ? [...experience, g.contributions] : experience,
            skills: mergeSkills(withoutSkills(p.skills, prev.languages), g.languages),
          };
        });
        const prs = g.contributions ? g.contributions.bullets.length : 0;
        const parts = [
          g.projects.length ? `${g.projects.length} project${g.projects.length === 1 ? "" : "s"}` : "",
          prs ? `open-source work in ${prs} repo${prs === 1 ? "" : "s"}` : "",
        ].filter(Boolean);
        const added = parts.length
          ? `Added ${parts.join(" and ")}.`
          : `github.com/${g.login} has no public work yet. Your link is on the resume.`;
        posthog.capture("resume_imported", { source: "github", count: g.projects.length, contributions: prs });

        if (!g.projects.length && !g.contributions) {
          setGhStatus({ state: "done", text: added });
          return;
        }
        await writeFromCode(g.login, id, added, g.projects.map((p) => p.name));
      } catch (e) {
        if (id !== request.current) return;
        onAnalyzing(null);
        setGhStatus({ state: "error", text: e instanceof Error ? e.message : "We couldn't reach GitHub." });
      }
    }, 900);
    return () => window.clearTimeout(t);
  }, [gh, setR, onAnalyzing, writeFromCode]);

  return (
    <Card title="Start from your GitHub" accent>
      <div className="space-y-5">
        <div>
          <label htmlFor="gh" className="text-[13px] font-medium text-[#d4d4d4]">GitHub</label>
          <div className="mt-1.5">
            <Prefixed id="gh" prefix="github.com/" value={gh} onChange={onGhChange} placeholder="username"
              trailing={ghStatus.state === "loading" ? <Spinner /> : ghStatus.state === "done" ? <span className="text-[#4ade80]">✓</span> : null} />
          </div>
          <p role="status" className={`mt-1.5 text-xs ${ghStatus.state === "error" ? "text-[#fca5a5]" : ghStatus.state === "done" ? "text-[#a7f3c4]" : "text-[#666]"}`}>
            {ghStatus.text || "Just type your username. We add your best repos and the pull requests you got merged into other projects."}
          </p>
          {failed && (
            <button
              type="button"
              onClick={() => {
                posthog.capture("resume_github_analysis_retried");
                void writeFromCode(failed, request.current, "", r.projects.filter((p) => p.source === "github").map((p) => p.name));
              }}
              className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#4ade80]/40 px-3 text-xs font-medium text-[#4ade80] hover:bg-[#4ade80]/10"
            >
              ↻ Try again
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ---------- form building blocks ---------- */

function Card({ title, children, accent }: { title: string; children: ReactNode; accent?: boolean }) {
  return (
    <section className={`mt-6 rounded-2xl border p-5 ${accent ? "border-[#4ade80]/25 bg-[#4ade80]/[0.03]" : "border-[#1c1c1c] bg-[#0f0f0f]"}`}>
      <h2 className="mb-4 font-mono text-[11px] font-medium uppercase tracking-[0.22em] text-[#4ade80]">{title}</h2>
      {children}
    </section>
  );
}

function ListCard<T extends { id: string; source?: string }>({ title, items, onChange, make, addLabel, heading, render, busy }: {
  title: string;
  /** Shown above the entries while something is being written for them; imported entries shimmer meanwhile. */
  busy?: ReactNode;
  items: T[];
  onChange: (items: T[]) => void;
  make: () => T;
  addLabel: string;
  heading: (item: T) => string;
  render: (item: T, set: (patch: Partial<T>) => void) => ReactNode;
}) {
  const move = (i: number, d: -1 | 1) => {
    const next = [...items];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <Card title={title}>
      {busy}
      <div className="space-y-4">
        {items.map((item, i) => (
          <div
            key={item.id}
            aria-busy={busy && item.source ? true : undefined}
            className={`relative overflow-hidden rounded-xl border bg-[#0b0b0b] p-4 transition-colors ${busy && item.source ? "border-[#4ade80]/25" : "border-[#1f1f1f]"}`}
          >
            {busy && item.source && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 animate-sweep bg-gradient-to-r from-transparent via-[#4ade80]/[0.07] to-transparent" />
            )}
            <div className="mb-3 flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#d4d4d4]">
                {heading(item).trim() || <span className="text-[#555]">New entry</span>}
              </span>
              <IconButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)} d="m6 15 6-6 6 6" />
              <IconButton label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)} d="m6 9 6 6 6-6" />
              <IconButton label="Remove" onClick={() => onChange(items.filter((x) => x.id !== item.id))} d="M6 6l12 12M18 6 6 18" danger />
            </div>
            {/* Editing an imported entry makes it theirs, so a later import won't replace it. */}
            {render(item, (patch) => onChange(items.map((x) => (x.id === item.id ? { ...x, ...patch, source: undefined } : x))))}
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange([...items, make()])}
        className={`${items.length ? "mt-4" : ""} flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#2a2a2a] text-sm text-[#a3a3a3] transition-colors hover:border-[#4ade80]/50 hover:text-white`}
      >
        <span aria-hidden="true" className="text-base leading-none">+</span> {addLabel}
      </button>
    </Card>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}

const inputClass =
  "h-11 w-full rounded-xl border border-[#1f1f1f] bg-[#111] px-3.5 text-[15px] outline-none placeholder:text-[#4a4a4a] focus:border-[#4ade80]/60";

function Field({ label, value, onChange, wide, placeholder, type = "text", autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; wide?: boolean; placeholder?: string;
  type?: string; autoComplete?: string;
}) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1.5 block text-[13px] text-[#8a8a8a]">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete ?? "off"}
        maxLength={200}
        className={inputClass}
      />
    </label>
  );
}

function Dates({ start, end, set }: { start: string; end: string; set: (p: { start?: string; end?: string }) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Start" value={start} onChange={(v) => set({ start: v })} placeholder="Jan 2023" />
      <Field label="End" value={end} onChange={(v) => set({ end: v })} placeholder="Present" />
    </div>
  );
}

function BulletsField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <label className="mt-3 block">
      <span className="mb-1.5 flex justify-between text-[13px] text-[#8a8a8a]">
        What you did
        <span className="text-[#555]">one point per line · **bold** keywords</span>
      </span>
      <textarea
        value={value.join("\n")}
        onChange={(e) => onChange(e.target.value.split("\n"))}
        rows={Math.max(3, value.length + 1)}
        placeholder={"Built …, used by …\nCut … from … to …"}
        className="w-full resize-y rounded-xl border border-[#1f1f1f] bg-[#111] px-3.5 py-2.5 text-[14px] leading-relaxed outline-none placeholder:text-[#4a4a4a] focus:border-[#4ade80]/60"
      />
    </label>
  );
}

function Prefixed({ id, prefix, value, onChange, placeholder, onEnter, onBlur, trailing }: {
  id: string; prefix: string; value: string; onChange: (v: string) => void; placeholder: string;
  onEnter?: () => void; onBlur?: () => void; trailing?: ReactNode;
}) {
  return (
    <div className="flex h-11 min-w-0 flex-1 items-center rounded-xl border border-[#1f1f1f] bg-[#111] px-3.5 focus-within:border-[#4ade80]/60">
      <span className="hidden font-mono text-[13px] text-[#666] min-[400px]:inline">{prefix}</span>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        onBlur={onBlur}
        placeholder={placeholder}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        className="h-full min-w-0 flex-1 bg-transparent pl-0.5 font-mono text-[13px] outline-none placeholder:text-[#444]"
      />
      {trailing && <span className="ml-2 flex shrink-0 items-center text-sm">{trailing}</span>}
    </div>
  );
}

const READING_STEPS = ["Reading your READMEs", "Mapping how each repo is built", "Going through your commits", "Picking your strongest work", "Writing your bullets"];

/** The Projects section while their GitHub is analyzed: what it's doing now, and which repo. */
function ReadingCode({ names }: { names: string[] }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 1600);
    return () => window.clearInterval(t);
  }, []);
  // About 30 seconds in all: each step gets a few ticks, and the last one stays.
  const step = Math.min(READING_STEPS.length - 1, Math.floor(tick / 4));
  const repo = names.length ? names[tick % names.length] : "";
  return (
    <div role="status" className="mb-4 overflow-hidden rounded-xl border border-[#4ade80]/20 bg-[#4ade80]/[0.04]">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-[#4ade80]/15 motion-reduce:hidden" />
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#4ade80]/25 border-t-[#4ade80]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[#ededed]">
            {READING_STEPS[step]}
            <span className="ml-1 inline-flex w-4 animate-pulse">…</span>
          </p>
          <p className="truncate font-mono text-[11px] text-[#6b7f70]">
            {step < READING_STEPS.length - 1 && repo ? `github.com/…/${repo}` : "Turning what you built into lines a recruiter reads"}
          </p>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#4b5b50]">
          {step + 1}/{READING_STEPS.length}
        </span>
      </div>
      <div className="relative h-[2px] bg-[#4ade80]/10">
        <span className="absolute top-0 h-full w-[35%] animate-scan bg-gradient-to-r from-transparent via-[#4ade80] to-transparent" />
      </div>
    </div>
  );
}

function Spinner({ dark }: { dark?: boolean }) {
  return <span className={`h-4 w-4 animate-spin rounded-full border-2 ${dark ? "border-[#0a0a0a]/20 border-t-[#0a0a0a]" : "border-[#333] border-t-[#4ade80]"}`} />;
}

function IconButton({ label, onClick, d, disabled, danger }: { label: string; onClick: () => void; d: string; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-7 w-7 items-center justify-center rounded-lg text-[#666] transition-colors hover:bg-[#1a1a1a] disabled:pointer-events-none disabled:opacity-25 ${danger ? "hover:text-[#f87171]" : "hover:text-white"}`}
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
      </svg>
    </button>
  );
}

