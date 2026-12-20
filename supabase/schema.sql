-- ============================================================================
-- English Daily - Supabase schema
-- ============================================================================
-- HOW TO RUN
--   Paste this entire file into the Supabase Dashboard -> SQL Editor for your
--   project and click "Run". It is idempotent and can be re-run safely.
--
-- REQUIRED ENV VARS (set in GitHub repo / local environment)
--   SUPABASE_URL                 - your project URL, e.g. https://xxxx.supabase.co
--   SUPABASE_SERVICE_ROLE_KEY    - service_role key (server-side scripts only;
--                                  it bypasses RLS, never expose it client-side)
--
-- SECURITY NOTE
--   RLS is enabled on all four tables below. No anon/authenticated policies are
--   defined ON PURPOSE: only the server-side scripts holding the service_role
--   key should read or write this data. The service_role bypasses RLS, while
--   the anon/public key gets zero access by default.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- emails_sent: one row per daily prompt email successfully sent
-- ----------------------------------------------------------------------------
create table if not exists public.emails_sent (
  id uuid primary key default gen_random_uuid(),
  recipient_email text not null,
  subject text not null,
  scenario text not null,
  task text,
  message_id text,
  day_index integer not null,
  sent_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- user_replies: user replies received by email (and optionally manual runs)
-- ----------------------------------------------------------------------------
create table if not exists public.user_replies (
  id uuid primary key default gen_random_uuid(),
  email_id uuid references public.emails_sent(id) on delete set null,
  reply_text text not null,
  source text not null default 'workflow_dispatch',
  source_message_id text,
  received_at timestamptz not null default now()
);

-- For projects created before source_message_id was added (idempotent migration)
alter table public.user_replies add column if not exists source_message_id text;

-- ----------------------------------------------------------------------------
-- scores: LLM scoring result for each reply
-- ----------------------------------------------------------------------------
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  reply_id uuid not null references public.user_replies(id) on delete cascade,
  correctness integer not null check (correctness between 1 and 10),
  politeness integer not null check (politeness between 1 and 10),
  suitability integer not null check (suitability between 1 and 10),
  total integer not null check (total between 3 and 30),
  feedback_markdown text not null,
  model_used text not null,
  scored_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- weekly_reviews: one aggregated review per week (upserted on week_start)
-- ----------------------------------------------------------------------------
create table if not exists public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  week_end date not null,
  emails_sent_count integer not null default 0,
  replies_received_count integer not null default 0,
  avg_correctness numeric(4,2) not null default 0,
  avg_politeness numeric(4,2) not null default 0,
  avg_suitability numeric(4,2) not null default 0,
  total_scores integer not null default 0,
  summary_markdown text not null,
  generated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Indexes for the common query patterns (time-range reports, lookups)
-- ----------------------------------------------------------------------------
create index if not exists idx_emails_sent_sent_at
  on public.emails_sent (sent_at desc);

create index if not exists idx_emails_sent_recipient_sent_at
  on public.emails_sent (recipient_email, sent_at desc);

create index if not exists idx_emails_sent_message_id
  on public.emails_sent (message_id)
  where message_id is not null;

create index if not exists idx_user_replies_received_at
  on public.user_replies (received_at desc);

create index if not exists idx_user_replies_email_id
  on public.user_replies (email_id);

create unique index if not exists idx_user_replies_source_message_id
  on public.user_replies (source_message_id)
  where source_message_id is not null;

create index if not exists idx_scores_reply_id
  on public.scores (reply_id);

create index if not exists idx_scores_scored_at
  on public.scores (scored_at desc);

create index if not exists idx_weekly_reviews_week_start
  on public.weekly_reviews (week_start desc);

-- ----------------------------------------------------------------------------
-- Row Level Security
-- Enabled with NO anon/authenticated policies on purpose: only the service_role
-- key used by server-side scripts can access these tables. Because RLS is on
-- and there are no permissive policies, the anon/public API key is denied all
-- reads and writes. service_role bypasses RLS.
-- ----------------------------------------------------------------------------
alter table public.emails_sent enable row level security;
alter table public.user_replies enable row level security;
alter table public.scores enable row level security;
alter table public.weekly_reviews enable row level security;