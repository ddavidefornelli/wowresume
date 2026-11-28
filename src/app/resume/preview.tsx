"use client";

import localFont from "next/font/local";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SKILL_LABELS, dateRange, websiteHref, websiteLabel, type Resume } from "@/lib/resume/model";

// Computer Modern, the font LaTeX typesets Jake's template in (SIL OFL, see fonts/OFL.txt).
const cmu = localFont({
  src: [
    { path: "./fonts/cmu-serif-500-roman.woff2", weight: "400", style: "normal" },
    { path: "./fonts/cmu-serif-500-italic.woff2", weight: "400", style: "italic" },
    { path: "./fonts/cmu-serif-700-roman.woff2", weight: "700", style: "normal" },
    { path: "./fonts/cmu-serif-700-italic.woff2", weight: "700", style: "italic" },
  ],
  display: "swap",
});

// US letter at 96px per inch, the page size Jake's template uses.
const PAGE_W = 816;
const PAGE_H = 1056;

/**
 * Renders the resume the way Jake's LaTeX template typesets it: same font, sizes, and spacing,
 * so what they see here is what the .tex compiles to. Printing this page gives the PDF.
 */
export function ResumePreview({ r, analyzing }: { r: Resume; analyzing?: string[] | null }) {
  const outer = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(PAGE_H);

  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / PAGE_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (paper.current) setHeight(Math.max(PAGE_H, paper.current.scrollHeight));
  }, [r]);

  const over = height > PAGE_H + 1;

  return (
    <div ref={outer} className="w-full print:w-auto">
      <div style={{ height: height * scale }} className="relative print:!h-auto">
        <div
          id="resume-paper"
          ref={paper}
          style={{ width: PAGE_W, minHeight: PAGE_H, transform: `scale(${scale})` }}
          className={`${cmu.className} absolute left-0 top-0 origin-top-left bg-white px-[48px] pb-[40px] pt-[44px] text-[14.67px] leading-[1.22] text-black shadow-[0_10px_40px_rgba(0,0,0,0.5)] print:static print:!min-h-0 print:!transform-none print:shadow-none`}
        >
          <Doc r={r} analyzing={analyzing ?? null} />
          {over && (
            <div
              aria-hidden="true"
              style={{ top: PAGE_H }}
              className="absolute inset-x-0 border-t-2 border-dashed border-[#f87171] print:hidden"
            >
              <span className="absolute right-2 top-1 rounded bg-[#f87171] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-white">
                Page 1 ends here
              </span>
            </div>
          )}
        </div>
      </div>
      {over && (
        <p className="mt-3 text-center text-sm text-[#f87171] print:hidden">
          Your resume runs past one page. Cut a few bullets to keep it to one.
        </p>
      )}
    </div>
  );
}

/* LaTeX sizes at 11pt, in px (1pt = 1.333px): \small 10pt, \large 14.4pt, \Huge 24.88pt. */
const SMALL = "text-[13.33px]";

function Doc({ r, analyzing }: { r: Resume; analyzing: string[] | null }) {
  const h = r.header;
  const contact: ReactNode[] = [];
  if (h.phone.trim()) contact.push(h.phone.trim());
  if (h.email.trim()) contact.push(<A href={`mailto:${h.email.trim()}`}>{h.email.trim()}</A>);
  if (h.location.trim()) contact.push(h.location.trim());
  if (h.linkedin.trim()) contact.push(<A href={`https://linkedin.com/in/${h.linkedin.trim()}`}>linkedin.com/in/{h.linkedin.trim()}</A>);
  if (h.github.trim()) contact.push(<A href={`https://github.com/${h.github.trim()}`}>github.com/{h.github.trim()}</A>);
  if (h.website.trim()) contact.push(<A href={websiteHref(h.website.trim())}>{websiteLabel(h.website.trim())}</A>);

  const edu = r.education.filter((e) => e.school.trim() || e.degree.trim());
  const exp = r.experience.filter((e) => e.title.trim() || e.company.trim());
  const proj = r.projects.filter((p) => p.name.trim());
  const skills = SKILL_LABELS.filter(([k]) => r.skills[k].trim());

  return (
    <>
      <header className="text-center">
        <h1 className={`text-[33.2px] font-bold leading-none [font-variant:small-caps] ${h.name.trim() ? "" : "text-[#bbb]"}`}>
          {h.name.trim() || "Your Name"}
        </h1>
        {contact.length > 0 && (
          <p className={`mt-[6px] ${SMALL}`}>
            {contact.map((c, i) => (
              <span key={i}>
                {i > 0 && <span className="mx-[5px]">|</span>}
                {c}
              </span>
            ))}
          </p>
        )}
      </header>

      {edu.length > 0 && (
        <Section title="Education">
          {edu.map((e) => (
            <Sub key={e.id} a={e.school} b={e.location} c={e.degree} d={dateRange(e.start, e.end)} />
          ))}
        </Section>
      )}

      {exp.length > 0 && (
        <Section title="Experience">
          {exp.map((e) => (
            <div key={e.id}>
              <Sub a={e.title} b={dateRange(e.start, e.end)} c={e.company} d={e.location} />
              <Bullets items={e.bullets} />
            </div>
          ))}
        </Section>
      )}

      {(proj.length > 0 || analyzing) && (
        <Section title="Projects">
          <Writing names={analyzing}>
          {proj.map((p) => (
            <div key={p.id} className="mt-[3px]">
              <div className="flex justify-between gap-4">
                <span className={SMALL}>
                  {p.url.trim() ? (
                    <a href={websiteHref(p.url.trim())} className="font-bold">{p.name.trim()}</a>
                  ) : (
                    <b>{p.name.trim()}</b>
                  )}
                  {p.tech.trim() && (
                    <>
                      <span className="mx-[4px]">|</span>
                      <i>{p.tech.trim()}</i>
                    </>
                  )}
                </span>
                <span className="shrink-0">{dateRange(p.start, p.end)}</span>
              </div>
              <Bullets items={p.bullets} />
            </div>
          ))}
          </Writing>
        </Section>
      )}

      {skills.length > 0 && (
        <Section title="Technical Skills">
          <div className={`mt-[3px] ${SMALL}`}>
            {skills.map(([k, label]) => (
              <div key={k}>
                <b>{label}</b>: {r.skills[k].trim()}
              </div>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function A({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className="underline underline-offset-[2px]">{children}</a>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-[10px]">
      <h2 className="border-b-[0.8px] border-black pb-[1px] text-[19.2px] leading-tight [font-variant:small-caps]">{title}</h2>
      <div className="pl-[14.4px]">{children}</div>
    </section>
  );
}

/** \resumeSubheading: bold title and right-aligned text, then an italic line under it. */
function Sub({ a, b, c, d }: { a: string; b: string; c: string; d: string }) {
  return (
    <div className="mt-[3px] pr-[3%]">
      <div className="flex justify-between gap-4">
        <b>{a.trim()}</b>
        <span className="shrink-0">{b.trim()}</span>
      </div>
      {(c.trim() || d.trim()) && (
        <div className={`flex justify-between gap-4 italic ${SMALL}`}>
          <span>{c.trim()}</span>
          <span className="shrink-0">{d.trim()}</span>
        </div>
      )}
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  const list = items.map((b) => b.trim()).filter(Boolean);
  if (!list.length) return null;
  return (
    <ul className={`mb-[2px] mt-[1px] list-disc pl-[30px] pr-[3%] ${SMALL} marker:text-[10px]`}>
      {list.map((b, i) => (
        <li key={i} className="pl-[2px]">
          <Bold text={b} />
        </li>
      ))}
    </ul>
  );
}

/** Renders **keyword** as bold, the same marking the LaTeX writer turns into \textbf. */
function Bold({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*.+?\*\*)/g).map((part, i) =>
        /^\*\*.+\*\*$/.test(part) ? <b key={i}>{part.slice(2, -2)}</b> : part.replace(/\*\*/g, ""),
      )}
    </>
  );
}

/* ---------- while the GitHub analysis writes the projects ---------- */

/**
 * The section being rewritten: its draft text dissolves into a mosaic that a soft wave keeps
 * passing over, with a status pill saying what the server is doing right now.
 */
function Writing({ names, children }: { names: string[] | null; children: ReactNode }) {
  if (!names) return <>{children}</>;
  return (
    // About the height the finished section will take, so the page doesn't jump when it lands.
    <div className="relative min-h-[300px]" aria-busy="true">
      <div aria-hidden="true" className="pointer-events-none select-none opacity-70 blur-[2px]">
        {children}
      </div>
      <Mosaic />
      <div className="absolute inset-0 flex items-center justify-center print:hidden">
        <Status names={names} />
      </div>
    </div>
  );
}

const CELL = 8; // px on the page; about 5px on screen at the usual preview size

/** A grid of soft gray squares over the blurred text; a diagonal wave lifts and tints them. */
function Mosaic() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let cols = 0;
    let rows = 0;
    let seed: Float32Array = new Float32Array(0);
    const fit = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(w / CELL);
      rows = Math.ceil(h / CELL);
      seed = Float32Array.from({ length: cols * rows }, Math.random);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = 0;
    const draw = (t: number) => {
      raf = still ? 0 : requestAnimationFrame(draw);
      if (t - last < 70) return; // ~14 fps keeps it chunky, like a picture still loading
      last = t;
      ctx.clearRect(0, 0, el.width, el.height);
      const span = cols + rows;
      const front = ((t / 1800) % 1.4) * span - 0.2 * span; // the wave sweeps from top-left to bottom-right
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          // Each square slowly flickers between a few grays.
          if (Math.random() < 0.04) seed[i] = Math.random();
          const d = x + y - front;
          const wave = Math.exp(-(d * d) / 60);
          const a = 0.55 + seed[i] * 0.35 - wave * 0.45;
          const g = 236 + Math.round(seed[i] * 14);
          ctx.fillStyle = wave > 0.25 ? `rgba(74,222,128,${(wave * 0.35).toFixed(3)})` : `rgba(${g},${g},${g},${a.toFixed(3)})`;
          ctx.fillRect(x * CELL, y * CELL, CELL - 1, CELL - 1);
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 h-full w-full print:hidden" />;
}

/** What the analysis is doing, step by step over its ~30 seconds, with elapsed time and progress. */
function Status({ names }: { names: string[] }) {
  const steps = useMemo(
    () => [
      ...names.slice(0, 4).flatMap((n) => [`Reading the README of ${n}`, `Going through your commits in ${n}`]),
      "Picking your strongest work",
      "Writing short, plain bullets",
      "Checking every date",
      "Almost done",
    ],
    [names],
  );
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const step = Math.min(steps.length - 1, Math.floor((seconds * steps.length) / 28));

  return (
    <div role="status" className="w-[430px] overflow-hidden rounded-xl border border-black/10 bg-white/95 font-sans shadow-[0_12px_40px_-8px_rgba(0,0,0,0.25)] backdrop-blur">
      <div className="flex items-center gap-3.5 px-5 py-4">
        <span aria-hidden="true" className="h-[22px] w-[22px] shrink-0 animate-spin rounded-full border-[2.5px] border-black/10 border-t-[#16a34a]" />
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline justify-between gap-3 text-[16px] font-semibold tracking-[-0.01em] text-[#111]">
            Writing your projects
            <span className="font-mono text-[13px] font-normal tabular-nums text-[#999]">{seconds}s</span>
          </p>
          <p key={step} className="animate-step-in mt-0.5 truncate text-[14px] text-[#666]">
            {steps[step]}…
          </p>
        </div>
      </div>
      <div className="h-[3px] bg-black/[0.06]">
        <div className="animate-fill h-full bg-[#16a34a]" />
      </div>
    </div>
  );
}
