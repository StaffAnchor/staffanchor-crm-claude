-- Funding stage of a person's current or last company, as a People filter.
-- Stages live in their own tables so the candidates table is never rewritten.
-- Funded = seed, series_a, series_b_plus. Others stored: bootstrapped, established. Unknown = no row.

create table if not exists public.company_stages (
  employer_key text primary key,
  company text not null,
  stage text not null check (stage in ('seed','series_a','series_b_plus','bootstrapped','established')),
  note text,
  source text,
  checked_on date not null default current_date,
  updated_by uuid references auth.users(id)
);
alter table public.company_stages enable row level security;
drop policy if exists "staff can read company stages" on public.company_stages;
create policy "staff can read company stages" on public.company_stages for select using ((select is_staff()));

create table if not exists public.candidate_funding (
  candidate_id uuid primary key references public.candidates(id) on delete cascade,
  stages text[] not null default '{}',
  companies text[] not null default '{}'
);
alter table public.candidate_funding enable row level security;
drop policy if exists "staff can read candidate funding" on public.candidate_funding;
create policy "staff can read candidate funding" on public.candidate_funding for select using ((select is_staff()));
create index if not exists candidate_funding_stages_idx on public.candidate_funding using gin (stages);

-- The current company and the last different company of each person (newest first in the CV timeline).
create or replace function public.candidate_top_companies(p_id uuid default null)
returns table (candidate_id uuid, employer_key text, name text)
language sql stable set search_path = public as $$
  with comps as (
    select c.id, public.employer_key(c.current_employer) k, c.current_employer nm, 0::bigint ord from public.candidates c
    where (p_id is null or c.id = p_id) and coalesce(c.is_demo,false) = false and c.duplicate_of is null
    union all
    select c.id, public.employer_key(e.j->>'company'), e.j->>'company', e.ord
    from public.candidates c
    cross join lateral jsonb_array_elements(case when jsonb_typeof(c.career_timeline_resume) = 'array' then c.career_timeline_resume else '[]'::jsonb end) with ordinality e(j, ord)
    where (p_id is null or c.id = p_id) and coalesce(c.is_demo,false) = false and c.duplicate_of is null
  ), firsts as (
    select id, k, (array_agg(nm order by ord))[1] nm, min(ord) mo from comps where k is not null group by id, k
  ), ranked as (
    select id, k, nm, row_number() over (partition by id order by mo) rn from firsts
  )
  select id, k, nm from ranked where rn <= 2
$$;

create or replace function public.refresh_candidate_funding(p_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.candidate_funding where p_id is null or candidate_id = p_id;
  insert into public.candidate_funding (candidate_id, stages, companies)
  select t.candidate_id, array_agg(distinct s.stage), array_agg(distinct s.company)
  from public.candidate_top_companies(p_id) t
  join public.company_stages s on s.employer_key = t.employer_key
  group by t.candidate_id;
end $$;

create or replace function public.trg_company_stages_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.refresh_candidate_funding(null); return null; end $$;
drop trigger if exists trg_company_stages_refresh on public.company_stages;
create trigger trg_company_stages_refresh after insert or update or delete on public.company_stages
  for each statement execute function public.trg_company_stages_refresh();

create or replace function public.trg_candidate_funding_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform public.refresh_candidate_funding(new.id); return null; end $$;
drop trigger if exists trg_candidate_funding_refresh on public.candidates;
create trigger trg_candidate_funding_refresh after insert or update of current_employer, career_timeline_resume on public.candidates
  for each row execute function public.trg_candidate_funding_refresh();

-- Admin sets or clears a company's stage. Stage null or '' clears it.
create or replace function public.set_company_stage(p_key text, p_name text, p_stage text, p_note text default null, p_source text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then raise exception 'Only an admin can set a company stage'; end if;
  if coalesce(p_stage,'') = '' then
    delete from public.company_stages where employer_key = p_key;
  else
    insert into public.company_stages (employer_key, company, stage, note, source, checked_on, updated_by)
    values (p_key, p_name, p_stage, nullif(p_note,''), nullif(p_source,''), current_date, auth.uid())
    on conflict (employer_key) do update set company = excluded.company, stage = excluded.stage, note = excluded.note, source = excluded.source, checked_on = current_date, updated_by = auth.uid();
  end if;
end $$;

-- Companies to label, most people first.
create or replace function public.company_stage_queue(p_limit int default 150, p_only_unlabelled boolean default true)
returns table (employer_key text, name text, people bigint, stage text)
language sql stable set search_path = public as $$
  select t.employer_key, (array_agg(t.name order by t.name))[1], count(distinct t.candidate_id), max(s.stage)
  from public.candidate_top_companies(null) t
  left join public.company_stages s on s.employer_key = t.employer_key
  group by t.employer_key
  having (not p_only_unlabelled) or max(s.stage) is null
  order by count(distinct t.candidate_id) desc, 2
  limit p_limit
$$;

-- Stages checked from news and funding pages on 2026-12-22. Thin or conflicting ones say so in the note.
insert into public.company_stages (employer_key, company, stage, note, source) values
 ('highperformrai','Highperformr.ai','seed','$3.5M seed, May 2024','https://yourstory.com/2024/05/funding-freshwork-duo-ai-tool-3-million-highperformr-social-media'),
 ('highperformr','Highperformr','seed','$3.5M seed, May 2024','https://yourstory.com/2024/05/funding-freshwork-duo-ai-tool-3-million-highperformr-social-media'),
 ('jeevaai','Jeeva AI','seed','$9M seed, Dec 2025','https://techstartups.com/2025/12/01/jeeva-ai-raises-9m-from-jll-spark-and-sapphire-ventures-to-build-human-centered-agentic-sales-tools'),
 ('zenskar','Zenskar','series_a','$15M Series A, Apr 2026','https://www.businesswire.com/news/home/20260416872552/en/Zenskar-Raises-15-Million-Series-A-to-Expand-Agentic-Capabilities-for-B2B-Revenue-Automation'),
 ('enthuai','Enthu.AI','seed','Pre-seed and seed, about $0.3M in total','https://inc42.com/company/enthu-ai/funding/'),
 ('premagic','Premagic','seed','Pre-seed, Rs 2 crore in 2021; reported profitable','https://india.entrepreneur.com/en-in/finance/premagic-raises-inr-2-crore-in-pre-seed-round/399744'),
 ('tranzact','TranZact','series_a','$7M Series A, Dec 2021','https://yourstory.com/2021/12/funding-alert-tranzact-sme-tech-startup-saas'),
 ('fleetx','Fleetx','series_b_plus','Series B $19.4M; later round reported','https://analyticsindiamag.com/ai-news-updates/ai-powered-fleet-management-platform-fleetx-io-raises-usd-19-4-mn-in-series-b'),
 ('fleetxio','Fleetx.io','series_b_plus','Series B $19.4M; later round reported','https://analyticsindiamag.com/ai-news-updates/ai-powered-fleet-management-platform-fleetx-io-raises-usd-19-4-mn-in-series-b'),
 ('xeboai','Xebo.ai','series_a','$10.5M Series A, Nov 2026','https://yourstory.com/2026/11/xeboai-bags-10-million-funding-from-emirates-growth-fund'),
 ('lambdatest','LambdaTest','series_b_plus','$38M Series D, Dec 2024','https://techcrunch.com/2024/12/10/software-testing-platform-lambdatest-secures-38-million-in-ai-push/'),
 ('exotel','Exotel','series_b_plus','Series D reported',null),
 ('leenaai','Leena AI','series_b_plus','$30M Series B led by Bessemer (headline only)',null),
 ('dronahq','DronaHQ','seed','Thin: about $1M in angel and seed, last round 2018','https://www.cbinsights.com/company/dronahq/financials'),
 ('infurnia','Infurnia','seed','Angel money only, about $3.5M to $4.9M; no venture round found','https://india.entrepreneur.com/news-and-trends/infurnia-technologies-secures-12-million-in-a-new-funding/464583')
on conflict (employer_key) do nothing;
