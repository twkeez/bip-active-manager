-- Review Pulse: what reviewers say. One row per summary of one practice's
-- recent Google reviews: what they praise, what they raise as concerns, and
-- a few things to act on, written by Claude from the review text. Made
-- monthly (review-themes job) and on demand from the practice's page.
-- Server only: RLS on, read by signed-in people, written with the service
-- key. Safe to run more than once.

create table if not exists public.review_themes (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.clients(id) on delete cascade,
  created_at timestamptz not null default now(),
  reviews_used integer not null default 0,
  reviews_from timestamptz null,
  reviews_to timestamptz null,
  themes jsonb null,
  model text null,
  error text null,
  cost_usd numeric(8,4) null
);

create index if not exists review_themes_client_idx
  on public.review_themes (client_id, created_at desc);

alter table public.review_themes enable row level security;

drop policy if exists "auth_read_review_themes" on public.review_themes;
create policy "auth_read_review_themes" on public.review_themes
  for select to authenticated using (true);
