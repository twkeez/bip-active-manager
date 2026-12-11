-- The tracking sheet decides each client's services and hours (Dec 11, 2026).
--
-- 1. tracking_sheet_accounts: the stored copy of "Marketing Services Tracking
--    2026", tab "Marketing Services". The morning job replaces it each day; the
--    app reads this copy, never the sheet, during the day.
--
-- 2. app_settings: small switches the app keeps. Two are used:
--    tracking_copy_services  {"on": false} until an admin turns copying on from
--                            the Team page, after looking at what would change.
--    sheet_fix_alert_people  the people emailed when someone presses
--                            "This looks wrong". Starts with Tom and Elyse.
--
-- 3. sheet_fix_requests: each "This looks wrong" report.
--
-- 4. A one-time copy of every client's current services and hours, taken
--    before the sheet starts rewriting them, so the old hand-kept values can
--    be looked at or put back. Nothing reads it; it can be dropped later.
--
-- All four are read and written only by the app's server (service key), so
-- row level security is on with no policies.
--
-- Safe to run more than once.

create table if not exists public.tracking_sheet_accounts (
  id bigserial primary key,
  sheet_row integer not null,
  account text not null,
  normalized_name text not null,
  strategist text,
  total_package_hours text,
  hours_for_strategist text,
  blog text,
  smm text,
  seo text,
  ppc text,
  orm text,
  read_at timestamptz not null default now(),
  read_by text
);
alter table public.tracking_sheet_accounts enable row level security;

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.app_settings enable row level security;

insert into public.app_settings (key, value, updated_by)
values ('tracking_copy_services', '{"on": false}'::jsonb, 'setup')
on conflict (key) do nothing;

insert into public.app_settings (key, value, updated_by)
select 'sheet_fix_alert_people', coalesce(jsonb_agg(id order by full_name), '[]'::jsonb), 'setup'
from public.profiles
where lower(email) = 'tom@beyondindigo.com' or full_name ilike 'elyse%'
on conflict (key) do nothing;

create table if not exists public.sheet_fix_requests (
  id bigserial primary key,
  client_id bigint not null references public.clients(id) on delete cascade,
  field text not null,
  sheet_value text,
  suggested_value text,
  note text,
  requested_by uuid references public.profiles(id) on delete set null,
  requested_by_name text,
  created_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'fixed', 'dismissed', 'sheet_changed')),
  closed_at timestamptz,
  closed_by text,
  emailed_to text,
  emailed_at timestamptz,
  email_error text
);
create index if not exists sheet_fix_requests_open_idx on public.sheet_fix_requests (client_id) where status = 'open';
alter table public.sheet_fix_requests enable row level security;

create table if not exists public.clients_services_backup_20261211 as
  select id, account_name, seo, ppc, smm, orm, blog, total_package_hours, hours_for_strategist, now() as copied_at
  from public.clients;
alter table public.clients_services_backup_20261211 enable row level security;
