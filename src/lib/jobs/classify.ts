/**
 * Reads structure out of a job's free text: what kind of role it is, how senior, where, which
 * tech it uses and how many years it asks for. Pure functions, shared by the sync (on the full
 * description), the server query (on title and location) and the browser (on a resume).
 */

// ── Roles ────────────────────────────────────────────────────────────────────

export type Role =
  | "frontend" | "backend" | "fullstack" | "software" | "mobile" | "ml" | "data" | "devops"
  | "security" | "embedded" | "qa" | "em" | "design" | "product" | "sales" | "marketing"
  | "support" | "ops" | "other";

export const ROLE_LABEL: Record<Role, string> = {
  frontend: "Frontend",
  backend: "Backend",
  fullstack: "Full-stack",
  software: "Software engineering",
  mobile: "Mobile",
  ml: "ML / AI",
  data: "Data",
  devops: "DevOps / Platform",
  security: "Security",
  embedded: "Embedded / Hardware",
  qa: "QA / SDET",
  em: "Engineering manager",
  design: "Design",
  product: "Product & programs",
  sales: "Sales & solutions",
  marketing: "Marketing",
  support: "Customer support & success",
  ops: "Business operations",
  other: "Other",
};

export const ENGINEERING = new Set<Role>([
  "frontend", "backend", "fullstack", "software", "mobile", "ml", "data", "devops", "security", "embedded", "qa", "em",
]);

// Checked in order: the first that matches wins, so more specific patterns come first.
const ROLE_RULES: [Role, RegExp][] = [
  ["em", /\b(engineering manager|manager,? (software |platform |infrastructure )?engineering|(director|head|vp|vice president),? (of )?(software )?engineering|cto)\b/i],
  ["sales", /\b(account (executive|director|manager)|sales|business development|bdr|sdr|solutions? (consultant|architect|engineer)|pre-?sales|customer engineer|partner(ship)?s? (manager|lead)|alliances|deal (strategist|pricing|desk)|renewals)\b/i],
  ["marketing", /\b(developer (relations|advocate|advocacy|evangelist|experiences?)|devrel|evangelist)\b/i],
  ["support", /\b(support|professional services|customer success|customer experience|technical account manager|onboarding specialist|implementation)\b/i],
  ["security", /\b(security|appsec|infosec|detection|threat|offensive|red team|cryptograph)/i],
  ["ml", /\b(machine learning|ml|ai|artificial intelligence|llm|deep learning|computer vision|nlp|research (scientist|engineer)|applied scientist|inference|model(s|ing)? (training|serving)|alignment|interpretability)\b/i],
  ["data", /\b(data|analytics|analyst|business intelligence|bi)\b/i],
  ["mobile", /\b(ios|android|mobile|react native|flutter)\b/i],
  ["devops", /\b(devops|sre|site reliability|platform|infrastructure|infra|cloud|reliability|production engineer|build|release|networking|systems engineer|kernel|database engineer|storage)\b/i],
  ["fullstack", /\bfull[- ]?stack\b/i],
  // "Mechanical Design Engineer" is hardware, not a frontend "design engineer".
  ["embedded", /\b(mechanical|physical|power|electrical|electronics?|chip|pcb|battery|thermal|structural|rf|analog|circuit|layout) design\b/i],
  ["frontend", /\b(front[- ]?end|ui engineer|web engineer|design engineer|web developer)\b/i],
  ["embedded", /\b(embedded|firmware|hardware|fpga|asic|silicon|electrical|robotics)\b/i],
  ["qa", /\b(qa|quality (assurance|engineer)|test(ing)? engineer|sdet|automation engineer)\b/i],
  ["backend", /\b(back[- ]?end|server|distributed systems|api|payments engineer)\b/i],
  ["design", /\b(designer|design|ux|ui|researcher|illustrat)/i],
  ["product", /\b(product manager|product management|product lead|product owner|program manager|tpm|product operations|head of product)\b/i],
  ["software", /\b(software|engineer|developer|programmer|swe)\b/i],
  ["ops", /\b(manager|administrative|coordinator|specialist)\b/i],
  ["marketing", /\b(marketing|growth|content|brand|communications|comms|seo|community|social media|events|pr manager|copywrit|demand gen)/i],
  ["ops", /\b(recruit|talent|people|hr|human resources|finance|financial|accounting|accountant|legal|counsel|paralegal|operations|office|executive assistant|payroll|tax|procurement|workplace|compliance|policy|strategy|analyst|controller|treasury|facilities|chief of staff)/i],
];

export function roleOf(title: string, department?: string | null): Role {
  for (const [role, re] of ROLE_RULES) if (re.test(title)) return role;
  if (department) for (const [role, re] of ROLE_RULES) if (re.test(department)) return role;
  return "other";
}

/** How close two roles are, 0–1. Someone aiming at one can usually do the other at this rate. */
const ADJACENT: Partial<Record<Role, Partial<Record<Role, number>>>> = {
  software: { frontend: 0.75, backend: 0.85, fullstack: 0.9, mobile: 0.5, devops: 0.5, qa: 0.4, data: 0.4, ml: 0.35, security: 0.35 },
  fullstack: { frontend: 0.75, backend: 0.75, software: 0.9 },
  frontend: { mobile: 0.4, design: 0.25 },
  backend: { devops: 0.55, data: 0.45, security: 0.35, ml: 0.3 },
  ml: { data: 0.6 },
  devops: { security: 0.4 },
  qa: { devops: 0.3 },
  em: { product: 0.3 },
};

export function roleAffinity(a: Role, b: Role): number {
  if (a === b) return 1;
  return Math.max(ADJACENT[a]?.[b] ?? 0, ADJACENT[b]?.[a] ?? 0);
}

// ── Seniority ────────────────────────────────────────────────────────────────

/** 0 intern · 1 entry · 2 mid · 3 senior · 4 staff and up */
export type Level = 0 | 1 | 2 | 3 | 4;
export const LEVEL_LABEL = ["Internship", "Entry level", "Mid level", "Senior", "Staff & up"] as const;

export function levelOf(title: string, employmentType?: string | null): Level | null {
  const t = title;
  if (/\b(intern(ship)?|co-?op|apprentice(ship)?|working student|werkstudent)\b/i.test(t) || /intern/i.test(employmentType ?? "")) return 0;
  if (/\b(staff|principal|distinguished|fellow|architect|head of|director|vp|vice president|chief|c[tefo]o)\b/i.test(t)) return 4;
  if (/\b(senior|sr\.?|lead|iii|iv)\b/i.test(t) || /\b(engineer|developer|scientist) (3|4)\b/i.test(t)) return 3;
  if (/\b(new grad(uate)?|graduate|junior|jr\.?|entry[- ]level|early career|associate|university|campus)\b/i.test(t) || /\b(engineer|developer|scientist),? (i|1)\b/i.test(t)) return 1;
  if (/\b(ii|mid[- ]level|intermediate)\b/i.test(t) || /\b(engineer|developer|scientist) 2\b/i.test(t)) return 2;
  if (/\bmanager\b/i.test(t)) return 3;
  return null;
}

/** "5+ yrs" style tag on a job, written by the sync from the full description. */
export const YEARS_TAG = /^(\d{1,2})\+ yrs$/;

/** The smallest "N+ years" a description asks for, when it asks. */
export function yearsRequired(text: string): number | null {
  const found: number[] = [];
  const re = /\b(\d{1,2})\s*(?:\+|plus)?\s*(?:-\s*\d{1,2}\s*)?(?:\+\s*)?years?(?:'|’)?\s+(?:of\s+)?(?:\w+\s+){0,4}?(?:experience|industry|professional|working|building|software|engineering|in\b)/gi;
  for (const m of text.matchAll(re)) {
    const n = Number.parseInt(m[1], 10);
    if (n >= 1 && n <= 20) found.push(n);
  }
  return found.length ? Math.min(...found) : null;
}

// ── Places ───────────────────────────────────────────────────────────────────

export type Region = "us" | "canada" | "uk" | "europe" | "latam" | "apac" | "mea" | "anywhere";

export const REGION_LABEL: Record<Region, string> = {
  us: "United States",
  canada: "Canada",
  uk: "United Kingdom",
  europe: "Europe",
  latam: "Latin America",
  apac: "Asia-Pacific",
  mea: "Middle East & Africa",
  anywhere: "Remote, anywhere",
};

const US_STATES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";

const REGION_RULES: [Region, RegExp][] = [
  ["us", new RegExp(`united states|\\busa?\\b|u\\.s\\.|america(?!s)|north america|\\b(${US_STATES})\\b(?![a-z])|new york|nyc|san francisco|bay area|seattle|austin|boston|chicago|los angeles|denver|atlanta|miami|washington|pittsburgh|portland|san jose|palo alto|mountain view|menlo park|sunnyvale|san diego|dallas|houston|philadelphia|phoenix|salt lake|raleigh|nashville|minneapolis|detroit|california|texas|colorado|illinois|massachusetts|virginia|georgia|oregon`, "i")],
  ["canada", /canada|toronto|vancouver|montr[eé]al|ottawa|calgary|waterloo|ontario|british columbia|quebec|north america|\b(ON|BC|QC|AB)\b(?![a-z])/i],
  ["uk", /united kingdom|\buk\b|britain|england|scotland|wales|london|manchester|edinburgh|cambridge, uk|bristol|belfast/i],
  ["europe", /europe|\beu\b|emea|germany|berlin|munich|m[üu]nchen|hamburg|frankfurt|france|paris|netherlands|amsterdam|ireland|dublin|spain|madrid|barcelona|portugal|lisbon|italy|milan|rome|poland|warsaw|krak[oó]w|sweden|stockholm|denmark|copenhagen|switzerland|z[üu]rich|geneva|austria|vienna|belgium|brussels|czech|prague|finland|helsinki|norway|oslo|romania|bucharest|greece|athens|hungary|budapest|estonia|tallinn|lithuania|latvia|serbia|belgrade|croatia|bulgaria|sofia|ukraine|luxembourg|united kingdom|\buk\b|london/i],
  ["latam", /latam|latin america|south america|brazil|brasil|s[aã]o paulo|rio de janeiro|mexico|m[eé]xico|argentina|buenos aires|colombia|bogot[aá]|medell[ií]n|chile|santiago|peru|lima|uruguay|montevideo|costa rica|americas/i],
  ["apac", /apac|asia|india|bangalore|bengaluru|hyderabad|pune|mumbai|delhi|gurgaon|chennai|singapore|japan|tokyo|osaka|australia|sydney|melbourne|brisbane|korea|seoul|china|beijing|shanghai|shenzhen|hong kong|taiwan|taipei|philippines|manila|indonesia|jakarta|vietnam|malaysia|kuala lumpur|thailand|bangkok|new zealand|auckland/i],
  ["mea", /middle east|\bmea\b|emea|israel|tel aviv|uae|dubai|abu dhabi|saudi|riyadh|qatar|egypt|cairo|turkey|istanbul|africa|nigeria|lagos|kenya|nairobi|south africa|cape town|johannesburg/i],
];

export function regionsOf(location: string | null | undefined, remote = false): Region[] {
  const loc = location ?? "";
  const out = REGION_RULES.filter(([, re]) => re.test(loc)).map(([r]) => r);
  if (remote && (out.length === 0 || /anywhere|worldwide|global|international/i.test(loc))) out.push("anywhere");
  return out;
}

export type WorkMode = "remote" | "hybrid" | "onsite";
export const MODE_LABEL: Record<WorkMode, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "Onsite" };

export function modeOf(job: { remote: boolean; location: string | null; title: string }): WorkMode {
  if (/hybrid/i.test(`${job.location ?? ""} ${job.title}`)) return "hybrid";
  return job.remote ? "remote" : "onsite";
}

// ── Skills ───────────────────────────────────────────────────────────────────

/**
 * Tech we look for, with the role it leans towards. The pattern runs on raw text, so short or
 * ambiguous names ("Go", "R", "C") need context or exact case.
 */
const SKILLS: [string, RegExp, Role?][] = [
  ["TypeScript", /\btypescript\b/i, "frontend"],
  ["JavaScript", /\bjavascript\b|\bes6\b/i, "frontend"],
  ["Python", /\bpython\b/i],
  ["Java", /\bjava\b(?!\s*script)/i, "backend"],
  ["Go", /\bgolang\b|\bGo\b(?=[,/)]|\s+(?:and|or|services|backend|microservices|programming|developer|engineer|code))/],
  ["Rust", /\brust\b/i],
  ["C++", /\bc\+\+|\bcpp\b/i],
  ["C#", /\bc#|\.net\b|\bdotnet\b/i, "backend"],
  ["C", /\bC\b(?=[,/)]|\s+(?:and|or)\b)/, "embedded"],
  ["Ruby", /\bruby\b/i, "backend"],
  ["Rails", /\brails\b/i, "backend"],
  ["PHP", /\bphp\b|\blaravel\b/i, "backend"],
  ["Swift", /\bswift(ui)?\b/i, "mobile"],
  ["Kotlin", /\bkotlin\b/i, "mobile"],
  ["Scala", /\bscala\b/i, "data"],
  ["Elixir", /\belixir\b/i, "backend"],
  ["SQL", /\bsql\b/i, "data"],
  ["React", /\breact(\.js|js)?\b(?!\s*native)/i, "frontend"],
  ["React Native", /\breact native\b/i, "mobile"],
  ["Next.js", /\bnext\.?js\b/i, "frontend"],
  ["Vue", /\bvue(\.js|js)?\b/i, "frontend"],
  ["Angular", /\bangular\b/i, "frontend"],
  ["Svelte", /\bsvelte(kit)?\b/i, "frontend"],
  ["CSS", /\bcss\b|\btailwind\b/i, "frontend"],
  ["Node.js", /\bnode(\.js|js)?\b/i, "backend"],
  ["Django", /\bdjango\b/i, "backend"],
  ["Flask", /\bflask\b|\bfastapi\b/i, "backend"],
  ["Spring", /\bspring( boot)?\b/i, "backend"],
  ["GraphQL", /\bgraphql\b/i, "backend"],
  ["gRPC", /\bgrpc\b|\bprotobuf\b/i, "backend"],
  ["Flutter", /\bflutter\b|\bdart\b/i, "mobile"],
  ["iOS", /\bios\b/i, "mobile"],
  ["Android", /\bandroid\b/i, "mobile"],
  ["PostgreSQL", /\bpostgres(ql)?\b/i, "backend"],
  ["MySQL", /\bmysql\b/i, "backend"],
  ["MongoDB", /\bmongo(db)?\b/i, "backend"],
  ["Redis", /\bredis\b/i, "backend"],
  ["Kafka", /\bkafka\b/i, "backend"],
  ["Spark", /\bspark\b|\bpyspark\b/i, "data"],
  ["Airflow", /\bairflow\b/i, "data"],
  ["dbt", /\bdbt\b/i, "data"],
  ["Snowflake", /\bsnowflake\b/i, "data"],
  ["BigQuery", /\bbigquery\b/i, "data"],
  ["Pandas", /\bpandas\b|\bnumpy\b/i, "data"],
  ["PyTorch", /\bpytorch\b|\btorch\b/i, "ml"],
  ["TensorFlow", /\btensorflow\b|\bkeras\b|\bjax\b/i, "ml"],
  ["LLMs", /\bllms?\b|large language model|\bgenai\b|generative ai|\brag\b|\bprompt engineering\b/i, "ml"],
  ["CUDA", /\bcuda\b|\bgpu kernels?\b|\btriton\b/i, "ml"],
  ["Docker", /\bdocker\b|\bcontainers?\b/i, "devops"],
  ["Kubernetes", /\bkubernetes\b|\bk8s\b|\bhelm\b/i, "devops"],
  ["Terraform", /\bterraform\b|\bpulumi\b|infrastructure as code/i, "devops"],
  ["AWS", /\baws\b|amazon web services|\bec2\b|\blambda\b/i, "devops"],
  ["GCP", /\bgcp\b|google cloud/i, "devops"],
  ["Azure", /\bazure\b/i, "devops"],
  ["Linux", /\blinux\b|\bunix\b/i, "devops"],
  ["CI/CD", /\bci\/cd\b|\bgithub actions\b|\bjenkins\b|\bbuildkite\b/i, "devops"],
  ["Observability", /\bprometheus\b|\bgrafana\b|\bdatadog\b|\bopentelemetry\b|\bobservability\b/i, "devops"],
  ["WebAssembly", /\bwebassembly\b|\bwasm\b/i],
  ["Figma", /\bfigma\b/i, "design"],
];

/** Canonical skill names found in some text. */
export function findSkills(text: string): string[] {
  if (!text) return [];
  return SKILLS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

const CANON = new Map(SKILLS.map(([name, re, role]) => [name.toLowerCase(), { name, re, role }]));

/** Maps whatever someone typed in their skills list ("reactjs", "Postgres") to our names. */
export function canonicalSkill(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const direct = CANON.get(t.toLowerCase());
  if (direct) return direct.name;
  // "Go" and "C" only match in context in prose; a skills list entry is the context.
  if (/^go(lang)?$/i.test(t)) return "Go";
  if (/^c$/i.test(t)) return "C";
  return findSkills(` ${t} `)[0] ?? null;
}

export const skillRole = (name: string): Role | undefined => CANON.get(name.toLowerCase())?.role;

/**
 * Tags saved with a job: the tech its full description names (most mentioned first, at most 10)
 * and the years of experience it asks for, as "5+ yrs".
 */
export function describeTags(description: string, existing: string[] = []): string[] {
  const skills = findSkills(description);
  const years = yearsRequired(description);
  const out = [...existing, ...skills];
  const seen = new Set<string>();
  const unique = out.filter((t) => {
    const k = t.toLowerCase();
    if (seen.has(k) || YEARS_TAG.test(t)) return false;
    seen.add(k);
    return true;
  });
  return [...unique.slice(0, 10), ...(years ? [`${years}+ yrs`] : [])];
}
