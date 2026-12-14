-- Sheet issues from the Client Services Tracking sheet (Dec 14, 2026).
--
-- The app doesn't read the Client Services Tracking sheet (websites in
-- build), so an issue there is logged here by hand and stays open until
-- someone marks it fixed or not a problem in the Sheet issues box on Home.
-- Admins and the sheet keepers see that box.
--
-- Run after supabase/migrations/20261211210000_sheet_issues.sql.
-- Safe to run more than once.

alter table public.sheet_issues drop constraint if exists sheet_issues_sheet_check;
alter table public.sheet_issues
  add constraint sheet_issues_sheet_check check (sheet in ('tracking', 'master', 'build'));

-- Rivertown, Active Projects tab row 11 (read Dec 14): Marketing says N, but
-- Tom says its SEO starts when the site launches.
insert into public.sheet_issues (issue_key, sheet, text)
select
  'build:marketing:rivertown animal hospital',
  'build',
  '"Rivertown Animal hospital" (Active Projects tab, row 11) has Marketing set to N, but its SEO starts when the site launches.'
where not exists (
  select 1 from public.sheet_issues s
  where s.issue_key = 'build:marketing:rivertown animal hospital'
    and s.status in ('open', 'dismissed')
);
