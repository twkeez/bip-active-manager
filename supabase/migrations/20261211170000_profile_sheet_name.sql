-- The Master Sheet decides who sees which client (Dec 11, 2026).
--
-- 1. profiles.sheet_name: the name a person goes by in the Master Sheet's
--    Strategist column ("Daniel", "Melissa"). Set on the Team page. Empty means
--    "use the first word of their name". Admin-only to change (the Team page
--    saves it with the service key; no new access rule is needed).
--
-- 2. A one-time copy of every client's current strategist fields, taken before
--    the sheet starts rewriting them, so the old hand-kept assignments can be
--    looked at or put back. Nothing reads this table; it can be dropped later.
--
-- Safe to run more than once.

alter table public.profiles
  add column if not exists sheet_name text;

comment on column public.profiles.sheet_name is
  'Name this person goes by in the Master Sheet Strategist column. Null: first word of full_name.';

create table if not exists public.clients_strategist_backup_20261211 as
  select id, account_name, marketing_strategist, strategist_user_id, strategist_user_ids, now() as copied_at
  from public.clients;

alter table public.clients_strategist_backup_20261211 enable row level security;
-- No policy: only the service key (and the SQL editor) can read the copy.
