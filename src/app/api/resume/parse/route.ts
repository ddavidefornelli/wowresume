import { MAX_RESUME_CHARS, parseResumeText } from "@/lib/resume/resume-parse";

/**
 * POST { text } → the builder's sections (header, education, experience, projects, skills) read
 * from the text of the resume they uploaded during onboarding (see src/lib/resume/resume-parse.ts).
 * Runs only when they press "Fill from my resume". The text goes to a model on OpenRouter and is
 * never stored, cached, or logged here.
 */

export const maxDuration = 120;

export async function POST(request: Request) {
  if (!process.env.OPENROUTER_API_KEY) {
    return Response.json({ error: "Reading resumes isn't configured." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (text.split(/\s+/).length < 40) {
    return Response.json({ error: "There isn't enough text in that resume to read." }, { status: 400 });
  }
  if (text.length > MAX_RESUME_CHARS * 2) {
    return Response.json({ error: "That resume is too long to read." }, { status: 413 });
  }

  try {
    return Response.json(await parseResumeText(text));
  } catch (e) {
    // Only the error's kind, never the resume text or the model's output.
    console.error("resume parse failed:", e instanceof Error ? e.name : typeof e);
    return Response.json({ error: "We couldn't read your resume right now." }, { status: 502 });
  }
}
