-- Sheet issues on Home (Dec 11, 2026).
--
-- Rows on the Master Sheet or the tracking sheet that the morning read
-- couldn't match. Each read opens new ones and closes the ones that are gone;
-- the sheet keepers (the people ticked under "Who gets the emails" on the Team
-- page) see the open ones on Home and can mark them fixed or not a problem.
--
-- Run after supabase/migrations/20261211200000_tracking_sheet.sql.
-- Read and written only by the app's server (service key), so row level
-- security is on with no policies. Safe to run more than once.

create table if not exists public.sheet_issues (
  id bigserial primary key,
  issue_key text not null,
  sheet text not null check (sheet in ('tracking', 'master')),
  text text not null,
  status text not null default 'open' check (status in ('open', 'fixed', 'dismissed', 'gone')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by text
);
create unique index if not exists sheet_issues_one_open_per_key on public.sheet_issues (issue_key) where status = 'open';
alter table public.sheet_issues enable row level security;

-- The first issue: the combined Long Meadow / Animal ER of Northwest Houston
-- row on the tracking sheet, which matches no practice on the Master Sheet.
-- Taken from the stored copy of the sheet, so it is added only once the sheet
-- has been read; otherwise the next read adds it.
insert into public.sheet_issues (issue_key, sheet, text)
select
  'tracking:unmatched:' || t.normalized_name,
  'tracking',
  'Row ' || t.sheet_row || ', "' || t.account || '", doesn''t match any practice with a Package on the Master Sheet, so its services and hours aren''t used.'
from public.tracking_sheet_accounts t
where t.account ilike 'Long Meadow Veterinary Clinic/Animal ER%'
  and not exists (
    select 1 from public.sheet_issues s
    where s.issue_key = 'tracking:unmatched:' || t.normalized_name
      and s.status in ('open', 'dismissed')
  );
