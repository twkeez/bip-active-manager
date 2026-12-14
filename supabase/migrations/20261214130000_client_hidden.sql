-- Hiding a client (Tom, Dec 14: "Hide them", for clients not on the Master Sheet).
--
-- Nothing is deleted. A hidden client keeps every record: reports, snapshots,
-- Basecamp threads, notes. It just drops out of the app's client lists and the
-- morning jobs, and an admin can bring it back from the Team page at any time.
--
-- Run after 20261214120000_sheet_issues_build_sheet.sql. Safe to run more than once.

alter table public.clients add column if not exists hidden_at timestamptz;
alter table public.clients add column if not exists hidden_by text;

comment on column public.clients.hidden_at is
  'When an admin hid this client. Null = shown. Hidden clients keep all records and can be brought back.';
comment on column public.clients.hidden_by is
  'Who hid this client (email). Cleared when it is brought back.';
