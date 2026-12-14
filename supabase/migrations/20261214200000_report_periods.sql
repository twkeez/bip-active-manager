-- Stored report periods (Tom, Dec 14 2026: "Calendar month", "Add quarterly",
-- "Build step 1").
--
-- Each closed calendar month and quarter is pulled from Google once, on the
-- 5th of the following month when the numbers have settled, and kept here.
-- Reports will read these rows (step 2) instead of the rolling nightly copies,
-- so a November report always shows exactly Nov 1-30 against Oct 1-31.
--
-- Nothing is deleted or changed in any existing table. Safe to run more than once.

create table if not exists public.report_periods (
  id bigserial primary key,
  client_id bigint not null references public.clients(id) on delete cascade,
  kind text not null check (kind in ('month', 'quarter')),
  start_date date not null,
  end_date date not null,
  label text not null,
  -- Set when every connected source for this client has a complete pull.
  -- A later "new report ready" alert for strategists will read this.
  ready_at timestamptz,
  -- For that alert: when the strategist was told. Nothing sets it yet.
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, kind, start_date),
  check (end_date >= start_date)
);

create table if not exists public.report_period_sources (
  id bigserial primary key,
  period_id bigint not null references public.report_periods(id) on delete cascade,
  client_id bigint not null references public.clients(id) on delete cascade,
  source text not null check (source in ('ga4', 'search_console', 'google_ads')),
  -- completed: every part read. partial: stored, but a part failed (retried).
  -- failed: nothing stored (retried). blocked: no access; needs a person.
  status text not null check (status in ('completed', 'partial', 'failed', 'blocked')),
  attempts integer not null default 1,
  error text,
  -- The GA4 property, Search Console site or Ads customer that was read.
  account text,
  data jsonb,
  pulled_at timestamptz not null default now(),
  unique (period_id, source)
);

create index if not exists report_periods_ready on public.report_periods (ready_at) where notified_at is null;
create index if not exists report_period_sources_client on public.report_period_sources (client_id);

-- Only the server reads and writes these for now; reports start reading them in step 2.
alter table public.report_periods enable row level security;
alter table public.report_period_sources enable row level security;

comment on table public.report_periods is
  'One closed calendar month or quarter per client, pulled once after it settled (the 5th of the next month).';
comment on table public.report_period_sources is
  'What each source (GA4, Search Console, Google Ads) returned for a stored report period.';
