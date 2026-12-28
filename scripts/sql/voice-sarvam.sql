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
