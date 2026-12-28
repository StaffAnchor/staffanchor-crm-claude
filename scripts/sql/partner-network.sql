-- Recruitment partner network, step 1: a role is opened to partners with its commission and guarantee locked,
-- partners apply with a pitch, an admin approves, and approval creates the existing mandate assignment.
-- Nothing is visible to partners until an admin changes a role from "Internal only".

alter table public.mandates
  add column if not exists partner_visibility text not null default 'internal',
  add column if not exists partner_commission_pct numeric(5,2),
  add column if not exists partner_guarantee_days integer,
  add column if not exists partner_apply_deadline date,
  add column if not exists partner_max_submissions integer,
  add column if not exists partner_published_at timestamptz;

alter table public.mandates drop constraint if exists mandates_partner_terms_chk;
alter table public.mandates add constraint mandates_partner_terms_chk check (
  partner_visibility in ('internal', 'selected', 'all')
  and (partner_visibility = 'internal' or (partner_commission_pct is not null and partner_guarantee_days is not null))
  and (partner_commission_pct is null or (partner_commission_pct > 0 and partner_commission_pct <= 20))
  and (partner_guarantee_days is null or partner_guarantee_days between 1 and 365)
  and (partner_max_submissions is null or partner_max_submissions > 0)
);

alter table public.mandate_assignments add column if not exists guarantee_days integer;

create table if not exists public.mandate_partner_invites (
  mandate_id uuid not null references public.mandates(id) on delete cascade,
  partner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (mandate_id, partner_id)
);
alter table public.mandate_partner_invites enable row level security;
drop policy if exists "admin manages partner invites" on public.mandate_partner_invites;
create policy "admin manages partner invites" on public.mandate_partner_invites
  for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create table if not exists public.partner_role_applications (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references public.mandates(id) on delete cascade,
  partner_id uuid not null references public.profiles(id) on delete cascade,
  pitch text not null,
  profile_url text,
  can_bring text,
  status text not null default 'applied' check (status in ('applied', 'approved', 'rejected', 'withdrawn')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (mandate_id, partner_id)
);
alter table public.partner_role_applications enable row level security;
drop policy if exists "partner reads own role applications" on public.partner_role_applications;
create policy "partner reads own role applications" on public.partner_role_applications
  for select using (partner_id = (select auth.uid()));
drop policy if exists "admin reads role applications" on public.partner_role_applications;
create policy "admin reads role applications" on public.partner_role_applications
  for select using (public.current_user_role() = 'admin');

-- Only an admin changes partner access, and the commission and guarantee stay put once a partner has applied or been approved.
create or replace function public.guard_partner_terms() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is not null and coalesce(public.current_user_role(), '') <> 'admin' then
    raise exception 'Only an admin can change partner access.';
  end if;
  if (new.partner_commission_pct is distinct from old.partner_commission_pct or new.partner_guarantee_days is distinct from old.partner_guarantee_days)
     and old.partner_published_at is not null
     and (exists (select 1 from public.partner_role_applications where mandate_id = old.id)
          or exists (select 1 from public.mandate_assignments where mandate_id = old.id)) then
    raise exception 'The commission and guarantee are locked once a partner has applied or been approved for this role.';
  end if;
  if new.partner_visibility <> 'internal' and new.partner_published_at is null then
    new.partner_published_at := now();
  end if;
  return new;
end $f$;
drop trigger if exists guard_partner_terms on public.mandates;
create trigger guard_partner_terms
  before update of partner_visibility, partner_commission_pct, partner_guarantee_days, partner_apply_deadline, partner_max_submissions
  on public.mandates for each row execute function public.guard_partner_terms();

-- Roles the signed-in partner may see. The client is never named: text goes through public_text().
create or replace function public.get_partner_open_roles()
returns table(
  mandate_id uuid, title text, category text, sub_domain text, cities text[], work_mode text,
  experience_min integer, experience_max integer, budget_min numeric, budget_max numeric, company text,
  overview text, responsibilities text, candidate_profile text,
  commission_pct numeric, guarantee_days integer, apply_deadline date, spots_left integer,
  my_status text, my_note text, posted_at timestamptz
)
language sql stable security definer set search_path to 'public' as $f$
  select
    m.id,
    public.public_text(m.role_title, m.client_name, m.private_terms),
    m.category, m.sub_domain,
    coalesce(m.cities, case when m.city is not null then array[m.city] else array[]::text[] end),
    m.work_mode, m.experience_min, m.experience_max, m.budget_min, m.budget_max,
    case when nullif(btrim(m.public_client_label), '') is not null
              and public.public_text(m.public_client_label, m.client_name, m.private_terms) = m.public_client_label
         then m.public_client_label else 'A confidential client' end,
    public.public_text(coalesce(m.jd_overview, m.job_description), m.client_name, m.private_terms),
    public.public_text(m.jd_responsibilities, m.client_name, m.private_terms),
    public.public_text(m.jd_candidate_profile, m.client_name, m.private_terms),
    coalesce(ma.commission_percentage_override, m.partner_commission_pct),
    coalesce(ma.guarantee_days, m.partner_guarantee_days),
    m.partner_apply_deadline,
    case when m.partner_max_submissions is null then null else greatest(0, m.partner_max_submissions - (
      select count(*) from public.candidate_mandate_links l join public.profiles lp on lp.id = l.added_by and lp.role = 'freelancer'
      where l.mandate_id = m.id))::integer end,
    coalesce(pra.status, case when ma.freelancer_id is not null then 'approved' end),
    pra.decision_note,
    m.partner_published_at
  from public.mandates m
  left join public.mandate_assignments ma on ma.mandate_id = m.id and ma.freelancer_id = auth.uid()
  left join public.partner_role_applications pra on pra.mandate_id = m.id and pra.partner_id = auth.uid()
  where public.current_user_role() = 'freelancer'
    and m.partner_visibility <> 'internal'
    and coalesce(m.is_archived, false) = false
    and (m.status = 'open' or ma.freelancer_id is not null)
    and (m.partner_visibility = 'all' or exists (select 1 from public.mandate_partner_invites i where i.mandate_id = m.id and i.partner_id = auth.uid()))
    and (m.partner_apply_deadline is null or m.partner_apply_deadline >= current_date or pra.id is not null or ma.freelancer_id is not null)
  order by m.partner_published_at desc nulls last;
$f$;

create or replace function public.partner_apply_to_mandate(p_mandate_id uuid, p_pitch text, p_profile_url text default null, p_can_bring text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare
  m record; me record; v_id uuid; v_status text; v_title text;
begin
  if coalesce(public.current_user_role(), '') <> 'freelancer' then raise exception 'Only partner accounts can apply for roles.'; end if;
  select * into me from public.profiles where id = auth.uid();
  select * into m from public.mandates where id = p_mandate_id;
  if m.id is null or m.status <> 'open' or coalesce(m.is_archived, false) or m.partner_visibility = 'internal'
     or (m.partner_visibility = 'selected' and not exists (select 1 from public.mandate_partner_invites i where i.mandate_id = m.id and i.partner_id = auth.uid())) then
    raise exception 'This role is not open for partners.';
  end if;
  if m.partner_apply_deadline is not null and m.partner_apply_deadline < current_date then raise exception 'The application deadline for this role has passed.'; end if;
  if exists (select 1 from public.mandate_assignments where mandate_id = m.id and freelancer_id = auth.uid()) then raise exception 'You are already working on this role.'; end if;
  if length(btrim(coalesce(p_pitch, ''))) < 40 then raise exception 'Tell us a little more about why you are the right partner for this role (at least 40 characters).'; end if;
  if length(p_pitch) > 2000 or length(coalesce(p_can_bring, '')) > 1000 or length(coalesce(p_profile_url, '')) > 300 then raise exception 'One of your answers is too long.'; end if;

  select status into v_status from public.partner_role_applications where mandate_id = m.id and partner_id = auth.uid();
  if v_status in ('applied', 'approved') then raise exception 'You have already applied for this role.'; end if;
  if v_status = 'rejected' then raise exception 'Your application for this role was not selected.'; end if;

  insert into public.partner_role_applications (mandate_id, partner_id, pitch, profile_url, can_bring)
  values (m.id, auth.uid(), btrim(p_pitch), nullif(btrim(coalesce(p_profile_url, '')), ''), nullif(btrim(coalesce(p_can_bring, '')), ''))
  on conflict (mandate_id, partner_id) do update
    set pitch = excluded.pitch, profile_url = excluded.profile_url, can_bring = excluded.can_bring,
        status = 'applied', decided_by = null, decided_at = null, decision_note = null, created_at = now(), updated_at = now()
  returning id into v_id;

  v_title := m.role_title;
  insert into public.notifications (user_id, type, title, body, link)
  select a.id, 'partner_application', coalesce(me.full_name, me.email) || ' applied to work on ' || v_title,
         left(btrim(p_pitch), 200), '/vendors'
  from public.profiles a where a.role = 'admin';
  return v_id;
end $f$;

create or replace function public.partner_withdraw_application(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $f$
begin
  update public.partner_role_applications set status = 'withdrawn', updated_at = now()
  where id = p_id and partner_id = auth.uid() and status = 'applied';
  if not found then raise exception 'There is no pending application to withdraw.'; end if;
end $f$;

-- Approving creates the mandate assignment with the terms the role was opened on.
create or replace function public.admin_decide_partner_application(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  a record; m record; p record;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can decide on a partner application.'; end if;
  select * into a from public.partner_role_applications where id = p_id for update;
  if a.id is null or a.status <> 'applied' then raise exception 'This application has already been decided or withdrawn.'; end if;
  select * into m from public.mandates where id = a.mandate_id;
  select * into p from public.profiles where id = a.partner_id;
  if p_approve then
    insert into public.mandate_assignments (mandate_id, freelancer_id, commission_percentage_override, guarantee_days)
    values (a.mandate_id, a.partner_id, m.partner_commission_pct, m.partner_guarantee_days)
    on conflict do nothing;
  end if;
  update public.partner_role_applications
    set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
        decision_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
    where id = a.id;
  insert into public.notifications (user_id, type, title, body, link)
  values (a.partner_id, 'partner_decision',
          case when p_approve then 'You are approved to work on ' else 'Your application was not selected for ' end || public.public_text(m.role_title, m.client_name, m.private_terms),
          nullif(btrim(coalesce(p_note, '')), ''), '/vendor/opportunities');
  return jsonb_build_object('approved', p_approve, 'partner_email', p.email, 'partner_name', p.full_name,
                            'role_title', public.public_text(m.role_title, m.client_name, m.private_terms));
end $f$;

-- Sets who can see a role and on what terms. Returns the partners who newly gained access so the caller can email them.
create or replace function public.admin_set_partner_access(
  p_mandate_id uuid, p_visibility text, p_commission numeric, p_guarantee integer,
  p_deadline date, p_max integer, p_partner_ids uuid[] default '{}'
) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  m record; before_ids uuid[]; after_ids uuid[]; notify_ids uuid[]; v_title text;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can change partner access.'; end if;
  if p_visibility not in ('internal', 'selected', 'all') then raise exception 'Choose who can see this role.'; end if;
  if p_visibility <> 'internal' and (p_commission is null or p_guarantee is null) then raise exception 'Choose a commission and a guarantee period.'; end if;
  if p_visibility = 'selected' and coalesce(array_length(p_partner_ids, 1), 0) = 0 then raise exception 'Pick at least one partner, or open the role to all approved partners.'; end if;
  select * into m from public.mandates where id = p_mandate_id for update;
  if m.id is null then raise exception 'Role not found.'; end if;

  before_ids := case m.partner_visibility
    when 'all' then array(select id from public.profiles where role = 'freelancer')
    when 'selected' then array(select partner_id from public.mandate_partner_invites where mandate_id = m.id)
    else '{}'::uuid[] end;

  update public.mandates set
    partner_visibility = p_visibility,
    partner_commission_pct = case when p_visibility = 'internal' then m.partner_commission_pct else p_commission end,
    partner_guarantee_days = case when p_visibility = 'internal' then m.partner_guarantee_days else p_guarantee end,
    partner_apply_deadline = p_deadline,
    partner_max_submissions = p_max
  where id = m.id;

  delete from public.mandate_partner_invites where mandate_id = m.id;
  if p_visibility = 'selected' then
    insert into public.mandate_partner_invites (mandate_id, partner_id)
    select m.id, id from public.profiles where role = 'freelancer' and id = any (p_partner_ids);
  end if;

  after_ids := case p_visibility
    when 'all' then array(select id from public.profiles where role = 'freelancer')
    when 'selected' then array(select partner_id from public.mandate_partner_invites where mandate_id = m.id)
    else '{}'::uuid[] end;
  notify_ids := array(select unnest(after_ids) except select unnest(before_ids));
  v_title := public.public_text(m.role_title, m.client_name, m.private_terms);

  if m.status = 'open' then
    insert into public.notifications (user_id, type, title, body, link)
    select unnest(notify_ids), 'partner_invite', 'New role open for partners: ' || v_title, null, '/vendor/opportunities';
  else
    notify_ids := '{}';
  end if;

  return jsonb_build_object('role_title', v_title,
    'notified', coalesce((select jsonb_agg(jsonb_build_object('email', email, 'name', full_name)) from public.profiles where id = any (notify_ids)), '[]'::jsonb));
end $f$;

-- Admin view of applications, with the partner's own profile from when they applied to join the network.
create or replace function public.admin_list_partner_applications(p_mandate_id uuid default null, p_status text default 'applied')
returns table(
  id uuid, mandate_id uuid, role_title text, partner_id uuid, partner_name text, partner_email text, agency_name text,
  pitch text, profile_url text, can_bring text, status text, created_at timestamptz, decision_note text,
  total_experience_years numeric, b2b_sales_hiring_experience_years numeric, roles_hired_for text[], industries_hired_for text[],
  linkedin_connections_band text, current_location text, linkedin_url text, expected_hours_per_week text
) language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can see partner applications.'; end if;
  return query
  select a.id, a.mandate_id, m.role_title, a.partner_id, p.full_name, p.email, va.name,
         a.pitch, a.profile_url, a.can_bring, a.status, a.created_at, a.decision_note,
         v.total_experience_years, v.b2b_sales_hiring_experience_years, v.roles_hired_for, v.industries_hired_for,
         v.linkedin_connections_band, v.current_location, v.linkedin_url, v.expected_hours_per_week
  from public.partner_role_applications a
  join public.mandates m on m.id = a.mandate_id
  join public.profiles p on p.id = a.partner_id
  left join public.vendor_agencies va on va.id = p.vendor_agency_id
  left join lateral (select * from public.vendor_applications x where x.vendor_agency_id = va.id order by x.created_at desc limit 1) v on true
  where (p_mandate_id is null or a.mandate_id = p_mandate_id) and (p_status is null or a.status = p_status)
  order by a.created_at desc;
end $f$;

-- Partners can submit candidates only while the role has room (when an admin set a cap).
create or replace function public.vendor_submit_candidate(p_mandate_id uuid, p_full_name text, p_email text, p_phone text default null::text, p_resume_file_url text default null::text, p_current_location text default null::text, p_total_experience_years numeric default null::numeric, p_current_employer text default null::text, p_current_job_title text default null::text, p_note text default null::text)
returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare
  v_candidate_id uuid; v_cap integer;
begin
  if coalesce(public.current_user_role(), '') <> 'freelancer' then
    raise exception 'Only vendor accounts can submit candidates through this function.';
  end if;

  if not exists (
    select 1 from public.mandate_assignments
    where mandate_id = p_mandate_id and freelancer_id = auth.uid()
  ) then
    raise exception 'You are not assigned to this mandate.';
  end if;

  select partner_max_submissions into v_cap from public.mandates where id = p_mandate_id;
  if v_cap is not null and (
    select count(*) from public.candidate_mandate_links l join public.profiles lp on lp.id = l.added_by and lp.role = 'freelancer'
    where l.mandate_id = p_mandate_id) >= v_cap then
    raise exception 'This role has reached the number of candidates partners can submit.';
  end if;

  insert into public.candidates (
    full_name, email, phone, resume_file_url, current_location,
    total_experience_years, current_employer, current_job_title,
    status, created_by, created_by_user, recruiter_seed_note
  ) values (
    p_full_name, p_email, p_phone, p_resume_file_url, p_current_location,
    p_total_experience_years, p_current_employer, p_current_job_title,
    'awaiting_input', 'vendor_submitted', auth.uid(), p_note
  )
  returning id into v_candidate_id;

  insert into public.candidate_mandate_links (candidate_id, mandate_id, stage, added_by)
  values (v_candidate_id, p_mandate_id, 'sourced', auth.uid());

  return v_candidate_id;
end;
$f$;

-- Only signed-in accounts can call these; each one also checks the caller's role itself.
revoke all on function public.get_partner_open_roles() from public, anon;
revoke all on function public.partner_apply_to_mandate(uuid, text, text, text) from public, anon;
revoke all on function public.partner_withdraw_application(uuid) from public, anon;
revoke all on function public.admin_decide_partner_application(uuid, boolean, text) from public, anon;
revoke all on function public.admin_set_partner_access(uuid, text, numeric, integer, date, integer, uuid[]) from public, anon;
revoke all on function public.admin_list_partner_applications(uuid, text) from public, anon;
grant execute on function public.get_partner_open_roles() to authenticated;
grant execute on function public.partner_apply_to_mandate(uuid, text, text, text) to authenticated;
grant execute on function public.partner_withdraw_application(uuid) to authenticated;
grant execute on function public.admin_decide_partner_application(uuid, boolean, text) to authenticated;
grant execute on function public.admin_set_partner_access(uuid, text, numeric, integer, date, integer, uuid[]) to authenticated;
grant execute on function public.admin_list_partner_applications(uuid, text) to authenticated;
