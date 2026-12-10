-- Review Pulse alerts: a new one- or two-star Google review, or the shown
-- rating dropping a tenth, for reputation (ORM) clients.
--
-- review_watch_state remembers the review count each practice had the last
-- time the review-alerts job pulled its newest reviews, so a pull happens only
-- when the count has gone up (DataForSEO, about 0.3 cents a pull), and a
-- missed night is caught up rather than skipped.
--
-- review_alerts keeps every alert, its suggested reply and whether its email
-- went out. dedupe_key makes each alert happen once however often the job
-- runs. Server only: RLS on and read by signed-in people; written by the job
-- with the service key. Safe to run more than once.

create table if not exists public.review_watch_state (
  client_id bigint primary key references public.clients(id) on delete cascade,
  last_count integer not null,
  last_rating numeric(2,1) null,
  last_pulled_at timestamptz null,
  updated_at timestamptz not null default now()
);

create table if not exists public.review_alerts (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.clients(id) on delete cascade,
  kind text not null check (kind in ('bad_review', 'rating_drop')),
  dedupe_key text not null unique,
  review_id text null,
  rating integer null,
  review_text text null,
  reviewer text null,
  reviewed_at timestamptz null,
  rating_before numeric(2,1) null,
  rating_after numeric(2,1) null,
  suggested_reply text null,
  reply_error text null,
  emailed_to text null,
  emailed_at timestamptz null,
  email_error text null,
  created_at timestamptz not null default now()
);

create index if not exists review_alerts_created_idx on public.review_alerts (created_at desc);
create index if not exists review_alerts_client_idx on public.review_alerts (client_id, created_at desc);

alter table public.review_watch_state enable row level security;
alter table public.review_alerts enable row level security;

drop policy if exists "auth_read_review_watch_state" on public.review_watch_state;
create policy "auth_read_review_watch_state" on public.review_watch_state
  for select to authenticated using (true);

drop policy if exists "auth_read_review_alerts" on public.review_alerts;
create policy "auth_read_review_alerts" on public.review_alerts
  for select to authenticated using (true);
