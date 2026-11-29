const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  hellip: "…",
  bull: "•",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /\+?\d[\d\s().-]{7,}\d/g;

/**
 * HTML (possibly entity-encoded twice, as Greenhouse sends it) → a short plain-text excerpt.
 * Emails and phone numbers are removed so we never store a recruiter's contact details.
 */
export function toSnippet(html: string | null | undefined, max = 400): string | null {
  const text = toPlainText(html);
  if (!text) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, "")}…`;
}

/** HTML (possibly entity-encoded twice) → plain text with contact details removed. */
export function toPlainText(html: string | null | undefined): string {
  if (!html) return "";
  return decodeEntities(
    decodeEntities(html)
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(EMAIL, "")
    .replace(PHONE, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function clean(s: unknown, max = 200): string | null {
  if (typeof s !== "string") return null;
  const t = decodeEntities(s).replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

export function toDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  // Lever sends epoch milliseconds; Arbeitnow-style feeds send seconds.
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const looksRemote = (...parts: (string | null | undefined)[]) =>
  parts.some((p) => !!p && /\bremote\b/i.test(p));
