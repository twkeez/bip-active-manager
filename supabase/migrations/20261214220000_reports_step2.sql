-- Reports step 2 (Tom, Dec 14 2026: "Reports step 2").
--
-- 1. Monthly or quarterly reporting for each client. Everyone starts monthly.
-- 2. Lets signed-in people read the stored report periods (step 1) for the
--    clients they can already see: admins every client, a strategist their own.
--    The report page reads them with the person's own session.
--
-- Nothing is deleted or changed in any existing row. Safe to run more than once.

alter table public.clients
  add column if not exists report_cadence text not null default 'month';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'clients_report_cadence_check'
  ) then
    alter table public.clients
      add constraint clients_report_cadence_check check (report_cadence in ('month', 'quarter'));
  end if;
end $$;

comment on column public.clients.report_cadence is
  'month or quarter: whether the client''s report covers a calendar month or quarter.';

-- Read access follows the clients table's own rule (the subquery runs under it).
drop policy if exists "report_periods_select_visible_clients" on public.report_periods;
create policy "report_periods_select_visible_clients" on public.report_periods
  for select to authenticated
  using (exists (select 1 from public.clients c where c.id = report_periods.client_id));

drop policy if exists "report_period_sources_select_visible_clients" on public.report_period_sources;
create policy "report_period_sources_select_visible_clients" on public.report_period_sources
  for select to authenticated
  using (exists (select 1 from public.clients c where c.id = report_period_sources.client_id));
