-- AI Recruiter calls that are not part of a reviewed campaign: a person clicking "Call with AI recruiter" in the CRM
-- ("manual"), and people who paid for the AI Recruiter call on the jobs site ("paid"). Each role gets one quiet campaign
-- per kind, started already approved, so the same dialer, budget, calling window and results handling are used.
alter table public.voice_campaigns add column if not exists kind text not null default 'screening';
alter table public.voice_campaigns drop constraint if exists voice_campaigns_kind_check;
alter table public.voice_campaigns add constraint voice_campaigns_kind_check check (kind in ('screening', 'paid', 'manual'));
create unique index if not exists voice_campaigns_one_per_kind on public.voice_campaigns (mandate_id, kind) where kind in ('paid', 'manual');

alter table public.voice_calls add column if not exists link_id uuid;
create index if not exists voice_calls_link_idx on public.voice_calls (link_id) where link_id is not null;

-- When the AI Recruiter took over the Rs 199 calls. Only people who paid after this moment are queued for an AI call;
-- anyone who paid earlier was promised a person and stays with the team. Empty means the AI does not take paid calls.
alter table public.voice_settings add column if not exists paid_ai_from timestamptz;
