-- AI recruiter call v2: a short spoken pitch per role, and a per-role switch for naming the company on calls.
alter table public.mandates
  add column if not exists call_pitch text,
  add column if not exists call_name_company boolean not null default true;
