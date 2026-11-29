-- What a model read from each posting's full description (see src/lib/jobs/insights.ts).
-- One row per job, written once by the insights cron. The description itself is never stored:
-- only these structured facts and a one-line summary.
create table if not exists public.job_insights (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  -- One plain sentence on what the job actually is.
  summary text check (summary is null or length(summary) <= 300),
  -- frontend | backend | … (see Role in src/lib/jobs/classify.ts)
  role text,
  -- 0 intern · 1 entry · 2 mid · 3 senior · 4 staff and up
  level smallint check (level is null or level between 0 and 4),
  min_years smallint check (min_years is null or min_years between 0 and 30),
  required_skills text[] not null default '{}',
  nice_skills text[] not null default '{}',
  -- Other must-haves: a degree, a clearance, a language, travel.
  requirements text[] not null default '{}',
  -- yes | no | unknown
  visa text not null default 'unknown' check (visa in ('yes', 'no', 'unknown')),
  model text not null,
  analyzed_at timestamptz not null default now()
);

-- RLS on with no policies: only the server (secret key) reads and writes.
alter table public.job_insights enable row level security;
