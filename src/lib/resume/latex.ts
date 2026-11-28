/**
 * Writes a Resume as LaTeX using Jake Ryan's template.
 * Template: https://github.com/jakegut/resume (MIT), by Jake Gutierrez, based on sb2nov/resume.
 * The preamble below is the template's own (with the pdfLaTeX-only unicode lines guarded); only the body is generated.
 */

import { SKILL_LABELS, dateRange, websiteHref, websiteLabel, type Resume } from "./model";

const PREAMBLE = String.raw`%-------------------------
% Resume in Latex
% Author : Jake Gutierrez
% Based off of: https://github.com/sb2nov/resume
% License : MIT
% Generated with wowresume
%------------------------

\documentclass[letterpaper,11pt]{article}

\usepackage{latexsym}
\usepackage[empty]{fullpage}
\usepackage{titlesec}
\usepackage{marvosym}
\usepackage[usenames,dvipsnames]{color}
\usepackage{verbatim}
\usepackage{enumitem}
\usepackage[hidelinks]{hyperref}
\usepackage{fancyhdr}
\usepackage[english]{babel}
\usepackage{tabularx}

\pagestyle{fancy}
\fancyhf{} % clear all header and footer fields
\fancyfoot{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}

% Adjust margins
\addtolength{\oddsidemargin}{-0.5in}
\addtolength{\evensidemargin}{-0.5in}
\addtolength{\textwidth}{1in}
\addtolength{\topmargin}{-.5in}
\addtolength{\textheight}{1.0in}

\urlstyle{same}

\raggedbottom
\raggedright
\setlength{\tabcolsep}{0in}

% Sections formatting
\titleformat{\section}{
  \vspace{-4pt}\scshape\raggedright\large
}{}{0em}{}[\color{black}\titlerule \vspace{-5pt}]

% Ensure that generate pdf is machine readable/ATS parsable
% (pdfLaTeX only; guarded so the file also builds with XeLaTeX or LuaLaTeX)
\ifdefined\pdfgentounicode
  \input{glyphtounicode}
  \pdfgentounicode=1
\fi

%-------------------------
% Custom commands
\newcommand{\resumeItem}[1]{
  \item\small{
    {#1 \vspace{-2pt}}
  }
}

\newcommand{\resumeSubheading}[4]{
  \vspace{-2pt}\item
    \begin{tabular*}{0.97\textwidth}[t]{l@{\extracolsep{\fill}}r}
      \textbf{#1} & #2 \\
      \textit{\small#3} & \textit{\small #4} \\
    \end{tabular*}\vspace{-7pt}
}

\newcommand{\resumeSubSubheading}[2]{
    \item
    \begin{tabular*}{0.97\textwidth}{l@{\extracolsep{\fill}}r}
      \textit{\small#1} & \textit{\small #2} \\
    \end{tabular*}\vspace{-7pt}
}

\newcommand{\resumeProjectHeading}[2]{
    \item
    \begin{tabular*}{0.97\textwidth}{l@{\extracolsep{\fill}}r}
      \small#1 & #2 \\
    \end{tabular*}\vspace{-7pt}
}

\newcommand{\resumeSubItem}[1]{\resumeItem{#1}\vspace{-4pt}}

\renewcommand\labelitemii{$\vcenter{\hbox{\tiny$\bullet$}}$}

\newcommand{\resumeSubHeadingListStart}{\begin{itemize}[leftmargin=0.15in, label={}]}
\newcommand{\resumeSubHeadingListEnd}{\end{itemize}}
\newcommand{\resumeItemListStart}{\begin{itemize}}
\newcommand{\resumeItemListEnd}{\end{itemize}\vspace{-5pt}}

%-------------------------------------------
%%%%%%  RESUME STARTS HERE  %%%%%%%%%%%%%%%%%%%%%%%%%%%%
`;

const SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  _: "\\_",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
};

/** Escapes plain text so LaTeX prints it as typed. */
export function tex(s: string) {
  return s
    .trim()
    .replace(/[\\&%$#_{}~^<>|]/g, (c) => SPECIAL[c])
    .replace(/[–—]/g, (c) => (c === "–" ? "--" : "---"))
    .replace(/"([^"]*)"/g, "``$1''");
}

/** Turns **keyword** (how bullets mark bold) into \textbf{keyword}. Runs after escaping; "*" isn't special to LaTeX. */
const bold = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "\\textbf{$1}").replace(/\*\*/g, "");

/**
 * Makes a URL safe inside \href. The query string is dropped: a raw "&" would break the
 * template's tabular rows, and resume links don't need tracking parameters.
 */
const url = (s: string) =>
  s.trim().replace(/[\\{}\s]/g, "").replace(/\?[^#]*/, "").replace(/[%#&~_^$]/g, (c) => `\\${c}`);

const dates = (start: string, end: string) => tex(dateRange(start, end, " -- ").replace(/\s+-\s+/g, " -- "));

const bullets = (items: string[], indent: string) => {
  const list = items.map((b) => b.trim()).filter(Boolean);
  if (!list.length) return "";
  return [
    `${indent}\\resumeItemListStart`,
    ...list.map((b) => `${indent}  \\resumeItem{${bold(tex(b))}}`),
    `${indent}\\resumeItemListEnd`,
  ].join("\n");
};

export function toLatex(r: Resume): string {
  const h = r.header;
  const out: string[] = [PREAMBLE, "", "\\begin{document}", ""];

  // ----- Heading
  const contact: string[] = [];
  if (h.phone.trim()) contact.push(tex(h.phone));
  if (h.email.trim()) contact.push(`\\href{mailto:${url(h.email)}}{\\underline{${tex(h.email)}}}`);
  if (h.location.trim()) contact.push(tex(h.location));
  if (h.linkedin.trim()) {
    contact.push(`\\href{https://linkedin.com/in/${url(h.linkedin)}}{\\underline{linkedin.com/in/${tex(h.linkedin)}}}`);
  }
  if (h.github.trim()) {
    contact.push(`\\href{https://github.com/${url(h.github)}}{\\underline{github.com/${tex(h.github)}}}`);
  }
  if (h.website.trim()) {
    contact.push(`\\href{${url(websiteHref(h.website))}}{\\underline{${tex(websiteLabel(h.website))}}}`);
  }
  out.push("%----------HEADING----------", "\\begin{center}");
  out.push(`    \\textbf{\\Huge \\scshape ${tex(h.name) || "Your Name"}} \\\\ \\vspace{1pt}`);
  if (contact.length) out.push(`    \\small ${contact.join(" $|$\n    ")}`);
  out.push("\\end{center}", "");

  // ----- Education
  const edu = r.education.filter((e) => e.school.trim() || e.degree.trim());
  if (edu.length) {
    out.push("%-----------EDUCATION-----------", "\\section{Education}", "  \\resumeSubHeadingListStart");
    for (const e of edu) {
      out.push(
        "    \\resumeSubheading",
        `      {${tex(e.school)}}{${tex(e.location)}}`,
        `      {${tex(e.degree)}}{${dates(e.start, e.end)}}`,
      );
    }
    out.push("  \\resumeSubHeadingListEnd", "");
  }

  // ----- Experience
  const exp = r.experience.filter((e) => e.title.trim() || e.company.trim());
  if (exp.length) {
    out.push("%-----------EXPERIENCE-----------", "\\section{Experience}", "  \\resumeSubHeadingListStart");
    for (const e of exp) {
      out.push(
        "",
        "    \\resumeSubheading",
        `      {${tex(e.title)}}{${dates(e.start, e.end)}}`,
        `      {${tex(e.company)}}{${tex(e.location)}}`,
      );
      const b = bullets(e.bullets, "      ");
      if (b) out.push(b);
    }
    out.push("", "  \\resumeSubHeadingListEnd", "");
  }

  // ----- Projects
  const proj = r.projects.filter((p) => p.name.trim());
  if (proj.length) {
    out.push("%-----------PROJECTS-----------", "\\section{Projects}", "    \\resumeSubHeadingListStart");
    for (const p of proj) {
      const name = p.url.trim()
        ? `\\href{${url(websiteHref(p.url))}}{\\textbf{${tex(p.name)}}}`
        : `\\textbf{${tex(p.name)}}`;
      const title = p.tech.trim() ? `${name} $|$ \\emph{${tex(p.tech)}}` : name;
      out.push("      \\resumeProjectHeading", `          {${title}}{${dates(p.start, p.end)}}`);
      const b = bullets(p.bullets, "          ");
      if (b) out.push(b);
    }
    out.push("    \\resumeSubHeadingListEnd", "");
  }

  // ----- Skills
  const skills = SKILL_LABELS.filter(([k]) => r.skills[k].trim());
  if (skills.length) {
    out.push(
      "%-----------PROGRAMMING SKILLS-----------",
      "\\section{Technical Skills}",
      " \\begin{itemize}[leftmargin=0.15in, label={}]",
      "    \\small{\\item{",
      skills.map(([k, label]) => `     \\textbf{${label}}{: ${tex(r.skills[k])}}`).join(" \\\\\n"),
      "    }}",
      " \\end{itemize}",
      "",
    );
  }

  out.push("", "%-------------------------------------------", "\\end{document}", "");
  return out.join("\n");
}
