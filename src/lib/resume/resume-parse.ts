/**
 * Server-side: turns the text of an uploaded resume into the builder's sections, so someone who
 * uploaded a resume during onboarding starts the builder from it instead of from blank boxes.
 * The text is sent to a model on OpenRouter and nothing is kept: no cache, no logs of the content.
 */

import { z } from "zod";
import { handleFrom, newId, type Resume } from "./model";
import { complete } from "./openrouter";

/** Long enough for a multi-page resume, short enough to bound the cost of one call. */
export const MAX_RESUME_CHARS = 30_000;
const MAX_ITEMS = 8;

const Output = z.object({
  header: z.object({
    name: z.string(),
    email: z.string(),
    phone: z.string(),
    location: z.string(),
    linkedin: z.string(),
    github: z.string(),
    website: z.string(),
  }),
  education: z.array(
    z.object({ school: z.string(), location: z.string(), degree: z.string(), start: z.string(), end: z.string() }),
  ),
  experience: z.array(
    z.object({
      title: z.string(),
      company: z.string(),
      location: z.string(),
      start: z.string(),
      end: z.string(),
      bullets: z.array(z.string()),
    }),
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      tech: z.array(z.string()),
      url: z.string(),
      start: z.string(),
      end: z.string(),
      bullets: z.array(z.string()),
    }),
  ),
  skills: z.object({
    languages: z.array(z.string()),
    frameworks: z.array(z.string()),
    tools: z.array(z.string()),
    libraries: z.array(z.string()),
  }),
});
const OUTPUT_SCHEMA = z.toJSONSchema(Output);
delete OUTPUT_SCHEMA.$schema;

const SYSTEM = `You copy a software engineer's existing resume into the fields of a resume builder (Jake Ryan's LaTeX template: header, Education, Experience, Projects, Technical Skills).

The text was extracted from a PDF or Word file, so lines may be out of order, split, or run together. Work out which parts belong together.

## Rules
- Copy, don't write. Use only what is in the text. Never invent a job, school, date, number, link, or skill. Leave a field as an empty string when the resume doesn't say it.
- Keep each bullet's facts and wording. You may only: fix obvious extraction damage (broken words, stray symbols, merged lines), drop the leading bullet character, and wrap the 1 or 2 most important technologies or numbers in a bullet with **double asterisks**.
- Dates: "Mon YYYY" when the month is given (e.g. "Sep 2021"), otherwise "YYYY". Use "Present" for current roles.
- header.linkedin and header.github: just the handle, not the URL. header.website: a personal site only, without "https://".
- education: one entry per degree. degree reads like "B.S. in Computer Science" or "MSc Artificial Intelligence".
- experience: jobs, internships, research and teaching positions, most recent first. A role with several titles at one company is one entry per title.
- projects: personal, school, or open-source projects. tech: the technologies the resume names for it, at most 4.
- skills: sort the skills the resume lists into languages; frameworks; tools (databases, cloud, DevOps, build and test tools); libraries. Proper capitalization, no duplicates.
- Leave out summaries, objectives, references, hobbies, and anything that is not one of these sections.`;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** A one-off date ("2022") comes back as both start and end; show it once, not "2022 – 2022". */
const dates = (start: string, end: string) => {
  const s = clean(start);
  const e = clean(end);
  return { start: s, end: e.toLowerCase() === s.toLowerCase() ? "" : e };
};
const list = (xs: string[], max = MAX_ITEMS) => [...new Set(xs.map(clean).filter(Boolean))].slice(0, max);
const bullets = (xs: string[]) => xs.map((b) => clean(b.replace(/^[•●▪◦\-–*]\s+/, ""))).filter(Boolean).slice(0, 6);

/** The builder's sections, read from resume text. Throws when the model call fails. */
export async function parseResumeText(text: string): Promise<Resume> {
  const out = await complete("resume_fields", Output, OUTPUT_SCHEMA, SYSTEM, text.slice(0, MAX_RESUME_CHARS), 8000);
  const h = out.header;
  return {
    header: {
      name: clean(h.name),
      email: clean(h.email),
      phone: clean(h.phone),
      location: clean(h.location),
      linkedin: handleFrom(h.linkedin, "linkedin"),
      github: handleFrom(h.github, "github"),
      website: clean(h.website).replace(/^https?:\/\//i, "").replace(/\/$/, ""),
    },
    education: out.education.slice(0, MAX_ITEMS).map((e) => ({
      id: newId(),
      school: clean(e.school),
      location: clean(e.location),
      degree: clean(e.degree),
      ...dates(e.start, e.end),
    })),
    experience: out.experience.slice(0, MAX_ITEMS).map((e) => ({
      id: newId(),
      title: clean(e.title),
      company: clean(e.company),
      location: clean(e.location),
      ...dates(e.start, e.end),
      bullets: bullets(e.bullets),
    })),
    projects: out.projects.slice(0, MAX_ITEMS).map((p) => ({
      id: newId(),
      name: clean(p.name),
      tech: list(p.tech, 4).join(", "),
      url: clean(p.url),
      ...dates(p.start, p.end),
      bullets: bullets(p.bullets),
    })),
    skills: {
      languages: list(out.skills.languages).join(", "),
      frameworks: list(out.skills.frameworks).join(", "),
      tools: list(out.skills.tools).join(", "),
      libraries: list(out.skills.libraries).join(", "),
    },
  };
}
