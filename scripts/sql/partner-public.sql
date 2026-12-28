-- Public partner page: anyone can see the basic roles; payout details need a verified registration (name, email, phone, CV).
-- Visitors are anonymous, so everything here is reached only through the server (service role). No visitor can read these tables directly.

create table if not exists public.partner_registrations (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  phone text not null,
  linkedin_url text,
  resume_file_path text,
  completed_at timestamptz,
  code_hash text,
  code_expires_at timestamptz,
  code_attempts integer not null default 0,
  code_window_start timestamptz,
  code_window_count integer not null default 0,
  email_verified_at timestamptz,
  vendor_application_id uuid references public.vendor_applications(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists partner_registrations_email on public.partner_registrations (lower(email));
alter table public.partner_registrations enable row level security;

create table if not exists public.partner_role_interests (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.vendor_applications(id) on delete cascade,
  mandate_id uuid not null references public.mandates(id) on delete cascade,
  pitch text not null,
  status text not null default 'interested' check (status in ('interested', 'approved', 'rejected', 'assigned', 'withdrawn')),
  created_at timestamptz not null default now(),
  unique (application_id, mandate_id)
);
alter table public.partner_role_interests enable row level security;
drop policy if exists "admin manages role interests" on public.partner_role_interests;
create policy "admin manages role interests" on public.partner_role_interests
  for all using (coalesce(public.current_user_role(), '') = 'admin') with check (coalesce(public.current_user_role(), '') = 'admin');

-- The roles shown on the public page. Client names never appear (same scrubber as the partner portal). Payout columns are
-- empty unless the caller says the visitor is verified, so a mistake in the page cannot leak them.
create or replace function public.get_public_partner_roles(p_include_payout boolean)
returns table(
  mandate_id uuid, title text, category text, sub_domain text, cities text[], work_mode text,
  experience_min integer, experience_max integer, budget_min numeric, budget_max numeric, company text, overview text,
  commission_pct numeric, guarantee_days integer, apply_deadline date, spots_left integer, posted_at timestamptz
) language sql stable security definer set search_path to 'public' as $f$
  select
    m.id,
    public.public_text(m.role_title, m.client_name, m.private_terms),
    m.category, m.sub_domain,
    coalesce(m.cities, case when m.city is not null then array[m.city] else array[]::text[] end),
    m.work_mode, m.experience_min, m.experience_max, m.budget_min, m.budget_max,
    case when nullif(btrim(m.public_client_label), '') is not null
              and public.public_text(m.public_client_label, m.client_name, m.private_terms) = m.public_client_label
         then m.public_client_label else 'A confidential client' end,
    left(public.public_text(coalesce(m.jd_overview, m.job_description), m.client_name, m.private_terms), 320),
    case when p_include_payout then m.partner_commission_pct end,
    case when p_include_payout then m.partner_guarantee_days end,
    m.partner_apply_deadline,
    case when m.partner_max_submissions is null then null else greatest(0, m.partner_max_submissions - (
      select count(*) from public.candidate_mandate_links l join public.profiles lp on lp.id = l.added_by and lp.role = 'freelancer'
      where l.mandate_id = m.id))::integer end,
    m.partner_published_at
  from public.mandates m
  where m.partner_visibility = 'all'
    and m.status = 'open'
    and coalesce(m.is_archived, false) = false
    and (m.partner_apply_deadline is null or m.partner_apply_deadline >= current_date)
  order by m.partner_published_at desc nulls last;
$f$;

-- When an approved registrant finishes setting up their account, the roles they asked for (and you approved) become theirs,
-- with the commission and guarantee that were set on the role.
create or replace function public.claim_partner_interests(p_agency_id uuid, p_profile_id uuid)
returns integer language plpgsql security definer set search_path to 'public' as $f$
declare
  i record; m record; n integer := 0;
begin
  for i in
    select pi.id, pi.mandate_id from public.partner_role_interests pi
    join public.vendor_applications va on va.id = pi.application_id
    where va.vendor_agency_id = p_agency_id and pi.status = 'approved'
  loop
    select * into m from public.mandates where id = i.mandate_id;
    if m.id is not null and m.status = 'open' and coalesce(m.is_archived, false) = false and m.partner_visibility <> 'internal' then
      insert into public.mandate_assignments (mandate_id, freelancer_id, commission_percentage_override, guarantee_days)
      values (m.id, p_profile_id, m.partner_commission_pct, m.partner_guarantee_days)
      on conflict do nothing;
      update public.partner_role_interests set status = 'assigned' where id = i.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $f$;

revoke all on function public.get_public_partner_roles(boolean) from public, anon, authenticated;
revoke all on function public.claim_partner_interests(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_public_partner_roles(boolean) to service_role;
grant execute on function public.claim_partner_interests(uuid, uuid) to service_role;
