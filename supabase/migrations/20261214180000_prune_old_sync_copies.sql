-- Keep only the synced copies the app reads (Tom, Dec 14: "Lets get rid of
-- things we aren't actively using."). Every night the syncs save a fresh copy
-- per client and nothing ever deleted the old ones, so the database grew past
-- the Supabase free plan's 500 MB.
--
-- What the app reads, and so what is kept:
--   Search Console: every screen reads the newest finished copy per client.
--     Monthly reports also read the copy covering the 28 days before it
--     (lib/reporting/keyword-periods.ts, picked by end date within 3 days).
--     So: the newest copy stays whole; for the last 40 days one copy in every
--     3 days stays as a "previous period" copy, with its pages and daily
--     numbers whole but only the client's tracked keywords kept among its
--     searches (the report reads nothing else from it). Everything else goes.
--   Google Analytics: only the newest finished copy is read (client page,
--     monthly reports, Client Snapshot, Coal Mines). Each copy already holds
--     both the last 30 days and the 31 days before, so nothing needs an older
--     copy. Keep the newest only (Tom, Dec 14).
--   Google Ads: Client Snapshot reads 75 days, reports the 30 days before the
--     newest. Keep 90 days, and always the newest.
--   Job log: Coal Mines reads the last 7 days. Keep 60.
-- Copies from the last 36 hours always stay, so a sync in progress is never
-- touched.
--
-- Deletes go in batches: call it again until "done" is true. The nightly job
-- (/api/cron/prune) does this each morning after the syncs.

-- Deleting a Search Console copy removes its daily numbers and sitemap rows
-- here (they have no cascade); these indexes keep that from scanning the
-- whole table each time.
create index if not exists idx_client_gsc_daily_metrics_snapshot
  on public.client_gsc_daily_metrics (snapshot_id);
create index if not exists idx_client_gsc_sitemaps_snapshot
  on public.client_gsc_sitemaps (snapshot_id);
create index if not exists idx_client_ads_signals_snapshot
  on public.client_ads_signals (snapshot_id);
create index if not exists idx_job_runs_started
  on public.job_runs (started_at);

create or replace function public.prune_old_sync_copies(max_copies integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  batch integer := greatest(1, least(coalesce(max_copies, 50), 5000));
  recent timestamptz := now() - interval '36 hours';
  gsc_ids bigint[];
  gsc_query_rows bigint := 0;
  gsc_trimmed_copies integer := 0;
  gsc_signal_rows bigint := 0;
  ga4_ids bigint[];
  ads_ids bigint[];
  job_rows bigint := 0;
  n bigint;
  left_gsc bigint;
  left_trim bigint;
  left_ga4 bigint;
  left_ads bigint;
  left_jobs bigint;
begin
  -- Search Console: which copies stay.
  create temp table if not exists prune_gsc_keep (id bigint primary key, kind text) on commit drop;
  truncate prune_gsc_keep;
  insert into prune_gsc_keep (id, kind)
  select distinct on (client_id) id, 'newest'
  from client_gsc_snapshots
  where run_status = 'completed' and start_date is not null and end_date is not null
  order by client_id, end_date desc, created_at desc
  on conflict do nothing;
  insert into prune_gsc_keep (id, kind)
  select id, 'recent' from client_gsc_snapshots where created_at >= recent
  on conflict do nothing;
  insert into prune_gsc_keep (id, kind)
  select id, 'previous'
  from client_gsc_snapshots
  where run_status = 'completed'
    and start_date is not null
    and end_date >= current_date - 40
    and (end_date - date '2000-01-01') % 3 = 0
  on conflict do nothing;

  -- 1. Delete the copies nothing reads, oldest first.
  select coalesce(array_agg(id), '{}') into gsc_ids from (
    select s.id from client_gsc_snapshots s
    where not exists (select 1 from prune_gsc_keep k where k.id = s.id)
    order by s.created_at
    limit batch
  ) x;
  if cardinality(gsc_ids) > 0 then
    select count(*) into gsc_query_rows from client_gsc_query_metrics where snapshot_id = any(gsc_ids);
    delete from client_gsc_daily_metrics where snapshot_id = any(gsc_ids);
    delete from client_gsc_sitemaps where snapshot_id = any(gsc_ids);
    -- Pages, searches and alerts go with the copy (on delete cascade).
    delete from client_gsc_snapshots where id = any(gsc_ids);
  end if;

  -- 2. "Previous period" copies: keep only tracked keywords among searches.
  -- A copy saved before full lists were kept (exactly 100 searches) is left
  -- whole, because the report reads its row count to know it was cut off.
  -- Clients tracking 100 or more keywords are left whole for the same reason.
  with targets as (
    select k.id as snapshot_id
    from prune_gsc_keep k
    join client_gsc_snapshots s on s.id = k.id
    where k.kind = 'previous'
      and not exists (select 1 from prune_gsc_keep n2 where n2.id = k.id and n2.kind <> 'previous')
      and (select count(*) from client_keyword_targets t where t.client_id = s.client_id) < 100
      and (select count(*) from (select 1 from client_gsc_query_metrics q
                                 where q.snapshot_id = k.id limit 102) c) > 101
    order by k.id
    limit batch
  ),
  gone as (
    delete from client_gsc_query_metrics q
    using targets t, client_gsc_snapshots s
    where q.snapshot_id = t.snapshot_id
      and s.id = t.snapshot_id
      and not exists (
        select 1 from client_keyword_targets kt
        where kt.client_id = s.client_id
          and lower(trim(kt.keyword)) = lower(trim(q.query))
      )
    returning q.snapshot_id
  )
  select count(*), count(distinct snapshot_id) into n, gsc_trimmed_copies from gone;
  gsc_query_rows := gsc_query_rows + n;

  -- Alerts are read for the newest copy only.
  with gone as (
    delete from client_gsc_signals g
    where g.snapshot_id in (select id from prune_gsc_keep where kind = 'previous')
      and g.snapshot_id not in (select id from prune_gsc_keep where kind <> 'previous')
    returning 1
  )
  select count(*) into gsc_signal_rows from gone;

  -- 3. Google Analytics: newest finished copy per client only (copies from the
  --    last 36 hours also stay, so a sync in progress is never touched).
  select coalesce(array_agg(id), '{}') into ga4_ids from (
    select g.id from client_ga4_snapshots g
    where g.created_at < now() - interval '36 hours'
      and g.id not in (
        select distinct on (client_id) id from client_ga4_snapshots
        where run_status = 'completed' order by client_id, created_at desc)
    order by g.created_at
    limit batch
  ) x;
  if cardinality(ga4_ids) > 0 then
    delete from client_ga4_snapshots where id = any(ga4_ids::integer[]);
  end if;

  -- 4. Google Ads: last 90 days, plus the newest finished copy per client.
  select coalesce(array_agg(id), '{}') into ads_ids from (
    select a.id from client_ads_snapshots a
    where a.created_at < now() - interval '90 days'
      and a.id not in (
        select distinct on (client_id) id from client_ads_snapshots
        where run_status = 'completed' order by client_id, created_at desc)
    order by a.created_at
    limit batch
  ) x;
  if cardinality(ads_ids) > 0 then
    delete from client_ads_snapshots where id = any(ads_ids);
  end if;

  -- 5. Job log: last 60 days.
  with gone as (
    delete from job_runs where id in (
      select id from job_runs where started_at < now() - interval '60 days'
      order by started_at limit batch * 20)
    returning 1
  )
  select count(*) into job_rows from gone;

  -- What is left to do.
  select count(*) into left_gsc from client_gsc_snapshots s
    where not exists (select 1 from prune_gsc_keep k where k.id = s.id);
  select count(*) into left_trim from prune_gsc_keep k
    join client_gsc_snapshots s on s.id = k.id
    where k.kind = 'previous'
      and not exists (select 1 from prune_gsc_keep n2 where n2.id = k.id and n2.kind <> 'previous')
      and (select count(*) from client_keyword_targets t where t.client_id = s.client_id) < 100
      and (select count(*) from (select 1 from client_gsc_query_metrics q
                                 where q.snapshot_id = k.id limit 102) c) > 101
      and exists (select 1 from client_gsc_query_metrics q
                  where q.snapshot_id = k.id
                    and not exists (select 1 from client_keyword_targets kt
                                    where kt.client_id = s.client_id
                                      and lower(trim(kt.keyword)) = lower(trim(q.query))));
  select count(*) into left_ga4 from client_ga4_snapshots g
    where g.created_at < now() - interval '36 hours'
      and g.id not in (select distinct on (client_id) id from client_ga4_snapshots
                       where run_status = 'completed' order by client_id, created_at desc);
  select count(*) into left_ads from client_ads_snapshots a
    where a.created_at < now() - interval '90 days'
      and a.id not in (select distinct on (client_id) id from client_ads_snapshots
                       where run_status = 'completed' order by client_id, created_at desc);
  select count(*) into left_jobs from job_runs where started_at < now() - interval '60 days';

  return jsonb_build_object(
    'done', left_gsc + left_trim + left_ga4 + left_ads + left_jobs = 0,
    'search_console_copies_deleted', cardinality(gsc_ids),
    'search_console_copies_trimmed', gsc_trimmed_copies,
    'search_rows_deleted', gsc_query_rows,
    'search_alert_rows_deleted', gsc_signal_rows,
    'analytics_copies_deleted', cardinality(ga4_ids),
    'ads_copies_deleted', cardinality(ads_ids),
    'job_log_rows_deleted', job_rows,
    'search_console_copies_left_to_delete', left_gsc,
    'search_console_copies_left_to_trim', left_trim,
    'analytics_copies_left', left_ga4,
    'ads_copies_left', left_ads,
    'job_log_rows_left', left_jobs
  );
end;
$$;

-- Only the server (service role) and Tom in the SQL editor may run it.
revoke all on function public.prune_old_sync_copies(integer) from public, anon, authenticated;
grant execute on function public.prune_old_sync_copies(integer) to service_role;
