-- Project Wiring items in Sheet issues (Dec 14, 2026).
--
-- The Response Report's list of names to fix moves into the Sheet issues box
-- on Home. Two of its cases are fixed on Project Wiring, not on a sheet: a
-- Master Sheet client with no Basecamp project linked, and a Basecamp project
-- more than one client record points at. This lets the box hold them.
--
-- Run after supabase/migrations/20261214120000_sheet_issues_build_sheet.sql.
-- Changes no rows. Safe to run more than once.

alter table public.sheet_issues drop constraint if exists sheet_issues_sheet_check;
alter table public.sheet_issues
  add constraint sheet_issues_sheet_check check (sheet in ('tracking', 'master', 'build', 'wiring'));
