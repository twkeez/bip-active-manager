-- Review Pulse: nearby competitors. One row per check of one practice: the
-- vets Google Maps shows near it for "veterinarian", with their rating and
-- review count. Checked monthly (review-competitors job) and on demand from
-- the practice's Review Pulse page. The practice's map location is kept so
-- later checks don't pay to look it up again. Server only: RLS on, read by
-- signed-in people, written with the service key or by admins through the
-- app's API route (which uses the service key). Safe to run more than once.

create table if not exists public.review_competitor_checks (
  id bigint generated always as identity primary key,
  client_id bigint not null references public.clients(id) on delete cascade,
  checked_at timestamptz not null default now(),
  search text not null default 'veterinarian',
  latitude double precision null,
  longitude double precision null,
  your_position integer null,
  listings jsonb not null default '[]'::jsonb,
  error text null,
  cost_usd numeric(8,4) null
);

create index if not exists review_competitor_checks_client_idx
  on public.review_competitor_checks (client_id, checked_at desc);

alter table public.review_competitor_checks enable row level security;

drop policy if exists "auth_read_review_competitor_checks" on public.review_competitor_checks;
create policy "auth_read_review_competitor_checks" on public.review_competitor_checks
  for select to authenticated using (true);
