-- Client Snapshot step 2 (Tom, Dec 14 2026: "Build step 2"): a strategist
-- ticks which of our Basecamp posts show under "What we did". Nothing shows
-- unless ticked.
--
-- One row per client and period (a month, or a quarter for a quarterly
-- client): the Basecamp recording ids of the ticked posts. Server only: RLS
-- on, no policies, nothing granted to the browser roles. Additive; touches
-- no existing table.

create table if not exists public.client_snapshot_work_picks (
  client_id bigint not null references public.clients(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  recording_ids bigint[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by_email text not null,
  primary key (client_id, period_start)
);

alter table public.client_snapshot_work_picks enable row level security;
revoke all on public.client_snapshot_work_picks from anon, authenticated;
