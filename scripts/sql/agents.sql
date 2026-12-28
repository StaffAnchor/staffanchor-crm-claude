-- Agents: the Screener keeps one written read per applicant (agent_screenings); the Chaser works from live data and only
-- remembers what a person snoozed (agent_snoozes). Nothing here sends anything: messages still go through the CRM's own routes.

create table if not exists public.agent_screenings (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null unique references public.candidate_mandate_links(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  mandate_id uuid not null references public.mandates(id) on delete cascade,
  verdict text,
  action text not null check (action in ('call_now', 'call_probe', 'call_unknown', 'suggest_pass')),
  headline text not null,
  strengths jsonb not null default '[]'::jsonb,
  gaps jsonb not null default '[]'::jsonb,
  questions jsonb not null default '[]'::jsonb,
  by_ai boolean not null default false,
  status text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);
create index if not exists agent_screenings_open_idx on public.agent_screenings (status, created_at desc);
create index if not exists agent_screenings_mandate_idx on public.agent_screenings (mandate_id);
alter table public.agent_screenings enable row level security;

drop policy if exists agent_screenings_staff_read on public.agent_screenings;
create policy agent_screenings_staff_read on public.agent_screenings for select to authenticated
  using (coalesce(public.current_user_role(), '') in ('admin', 'recruiter', 'partner'));
drop policy if exists agent_screenings_staff_update on public.agent_screenings;
create policy agent_screenings_staff_update on public.agent_screenings for update to authenticated
  using (coalesce(public.current_user_role(), '') in ('admin', 'recruiter', 'partner'))
  with check (coalesce(public.current_user_role(), '') in ('admin', 'recruiter', 'partner'));

create table if not exists public.agent_snoozes (
  key text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  until timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (key, user_id)
);
alter table public.agent_snoozes enable row level security;
drop policy if exists agent_snoozes_own on public.agent_snoozes;
create policy agent_snoozes_own on public.agent_snoozes for all to authenticated
  using (user_id = auth.uid() and coalesce(public.current_user_role(), '') in ('admin', 'recruiter', 'partner'))
  with check (user_id = auth.uid() and coalesce(public.current_user_role(), '') in ('admin', 'recruiter', 'partner'));
