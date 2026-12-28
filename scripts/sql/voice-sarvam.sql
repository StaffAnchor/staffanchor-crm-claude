-- Keeps every webhook payload the voice provider sends, exactly as received. Service role only: no policies, so nobody
-- else can read or write it. Cleared after 30 days by the same nightly job that expires recordings (not added here).
create table if not exists public.voice_webhook_events (
  id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default now(),
  provider text not null,
  payload jsonb not null,
  matched_call_id uuid references public.voice_calls(id) on delete set null,
  note text
);
alter table public.voice_webhook_events enable row level security;
create index if not exists voice_webhook_events_received_idx on public.voice_webhook_events (received_at desc);

-- The role-specific questions written for a campaign, shown to the recruiter before approval and sent to the agent.
alter table public.voice_campaigns add column if not exists role_brief text;
alter table public.voice_campaigns add column if not exists role_brief_ai boolean not null default false;

-- Automatic calling: one settings row (switch + daily budget with carry-forward), the cost of each call, and callbacks.
create table if not exists public.voice_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  daily_budget_inr numeric not null default 400 check (daily_budget_inr >= 0),
  rate_per_min_inr numeric not null default 3.5 check (rate_per_min_inr > 0),
  budget_start date not null default ((now() at time zone 'Asia/Kolkata')::date),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.voice_settings (id) values (true) on conflict do nothing;
alter table public.voice_settings enable row level security;

alter table public.voice_calls add column if not exists cost_inr numeric;
alter table public.voice_calls add column if not exists is_callback boolean not null default false;
alter table public.voice_calls add column if not exists callback_log_id uuid;
alter table public.voice_calls add column if not exists last_result_id text;
create index if not exists voice_calls_due_idx on public.voice_calls (next_attempt_at) where status = 'queued';

-- Total spent, spent today, and calls in flight, for the budget check. Service role only.
create or replace function public.voice_spend(p_today_start timestamptz)
returns table(total numeric, today numeric, dialing integer)
language sql security definer set search_path = public as $$
  select coalesce(sum(cost_inr), 0),
         coalesce(sum(cost_inr) filter (where last_attempt_at >= p_today_start), 0),
         (count(*) filter (where status = 'dialing'))::integer
  from public.voice_calls;
$$;
revoke all on function public.voice_spend(timestamptz) from public, anon, authenticated;
grant execute on function public.voice_spend(timestamptz) to service_role;
