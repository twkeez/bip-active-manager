-- View as: an admin sees BIP Control exactly as another team member does
-- (lib/auth/view-as.ts). Each time someone starts viewing as another person,
-- a row records who, as whom, and when; stopping fills ended_at.
-- Written only by the server with the service key, so browsers get no access.
create table if not exists public.view_as_log (
  id bigint generated always as identity primary key,
  viewer_id uuid not null,
  viewer_email text not null,
  viewed_id uuid not null,
  viewed_email text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists view_as_log_started on public.view_as_log (started_at desc);
alter table public.view_as_log enable row level security;
revoke all on public.view_as_log from anon, authenticated;
