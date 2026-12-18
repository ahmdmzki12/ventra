-- UNTESTED draft. Run against a throwaway Supabase project first. Guest sessions are not covered yet.
create table public.missions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('business_starter','smart_purchase')),
  status text not null default 'draft' check (status in
    ('draft','planning','running','waiting_for_input','waiting_for_approval','validating','completed','failed','cancelled')),
  input jsonb not null,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.mission_events (
  id bigint generated always as identity primary key,
  mission_id uuid not null references public.missions(id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  mission_id uuid references public.missions(id) on delete set null,
  storage_path text not null, mime text not null, bytes int not null, sha256 text not null,
  expires_at timestamptz not null, deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.evidence_sources (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  source_url text, upload_id uuid references public.uploads(id),
  source_type text not null, reliability_tier text not null,
  excerpt text, retrieved_at timestamptz not null, published_at timestamptz,
  content_hash text, confidence text, limitations jsonb not null default '[]'
);
create table public.usage_records (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  mission_id uuid references public.missions(id) on delete set null,
  kind text not null, quantity numeric not null, cost numeric,
  created_at timestamptz not null default now()
);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null unique references public.missions(id) on delete cascade,
  type text not null, content jsonb not null, validation_status text not null,
  created_at timestamptz not null default now()
);

alter table public.missions enable row level security;
alter table public.mission_events enable row level security;
alter table public.uploads enable row level security;
alter table public.evidence_sources enable row level security;
alter table public.usage_records enable row level security;
alter table public.reports enable row level security;

-- Owners may READ their own rows. All writes go through the backend (service role), never from the browser.
create policy missions_read on public.missions for select using (owner_id = auth.uid());
create policy uploads_read on public.uploads for select using (owner_id = auth.uid());
create policy usage_read on public.usage_records for select using (owner_id = auth.uid());
create policy events_read on public.mission_events for select
  using (exists (select 1 from public.missions m where m.id = mission_id and m.owner_id = auth.uid()));
create policy evidence_read on public.evidence_sources for select
  using (exists (select 1 from public.missions m where m.id = mission_id and m.owner_id = auth.uid()));
create policy reports_read on public.reports for select
  using (exists (select 1 from public.missions m where m.id = mission_id and m.owner_id = auth.uid()));
