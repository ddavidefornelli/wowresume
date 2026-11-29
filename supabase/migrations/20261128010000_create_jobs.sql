-- Job listings, pulled from two kinds of public sources (see src/lib/jobs/):
--   1. Companies' own ATS job boards (Greenhouse, Lever, Ashby), which they publish for reuse.
--   2. Licensed aggregator APIs (Remotive, Adzuna), shown with attribution and a link back.
-- Only metadata and a short snippet are stored, never the full description. Apply links
-- always go to the original posting.

-- Companies whose ATS board we follow. Add a row to start tracking a company.
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  ats text not null check (ats in ('greenhouse', 'lever', 'ashby')),
  ats_slug text not null,
  website text,
  active boolean not null default true,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  unique (ats, ats_slug)
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  -- greenhouse | lever | ashby | remotive | adzuna
  source text not null,
  external_id text not null,
  company_id uuid references public.companies (id) on delete cascade,
  company_name text not null,
  title text not null,
  location text,
  remote boolean not null default false,
  employment_type text,
  department text,
  salary text,
  tags text[] not null default '{}',
  -- Short plain-text excerpt with emails and phone numbers removed.
  snippet text check (snippet is null or length(snippet) <= 600),
  -- Where "Apply" sends the user: always the original posting (for aggregators, their page).
  apply_url text not null,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Set when the posting disappears from its source. Closed jobs are hidden.
  closed_at timestamptz,
  unique (source, external_id)
);

create index if not exists jobs_open_posted_idx on public.jobs (posted_at desc) where closed_at is null;
create index if not exists jobs_company_idx on public.jobs (company_id);

-- RLS on with no policies: only the server (secret key) reads and writes.
alter table public.companies enable row level security;
alter table public.jobs enable row level security;

-- Starter list: companies with public boards, checked on 2026-11-28.
insert into public.companies (name, ats, ats_slug, website) values
  ('Vercel', 'greenhouse', 'vercel', 'https://vercel.com'),
  ('Figma', 'greenhouse', 'figma', 'https://figma.com'),
  ('Discord', 'greenhouse', 'discord', 'https://discord.com'),
  ('Airtable', 'greenhouse', 'airtable', 'https://airtable.com'),
  ('GitLab', 'greenhouse', 'gitlab', 'https://gitlab.com'),
  ('Cloudflare', 'greenhouse', 'cloudflare', 'https://cloudflare.com'),
  ('Stripe', 'greenhouse', 'stripe', 'https://stripe.com'),
  ('Anthropic', 'greenhouse', 'anthropic', 'https://anthropic.com'),
  ('Databricks', 'greenhouse', 'databricks', 'https://databricks.com'),
  ('Duolingo', 'greenhouse', 'duolingo', 'https://duolingo.com'),
  ('Spotify', 'lever', 'spotify', 'https://spotify.com'),
  ('Palantir', 'lever', 'palantir', 'https://palantir.com'),
  ('OpenAI', 'ashby', 'openai', 'https://openai.com'),
  ('Linear', 'ashby', 'linear', 'https://linear.app'),
  ('Notion', 'ashby', 'notion', 'https://notion.so'),
  ('Ramp', 'ashby', 'ramp', 'https://ramp.com'),
  ('Vanta', 'ashby', 'vanta', 'https://vanta.com'),
  ('Supabase', 'ashby', 'supabase', 'https://supabase.com'),
  ('PostHog', 'ashby', 'posthog', 'https://posthog.com'),
  ('Cursor', 'ashby', 'cursor', 'https://cursor.com')
on conflict (ats, ats_slug) do nothing;
