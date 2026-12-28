-- Partners hub: agreements sent to partners and accepted by them, plus admin-only overview functions.
-- Everything here is admin-only except a partner reading and accepting their own agency's agreement.

create or replace function public.my_vendor_agency_id() returns uuid
language sql stable security definer set search_path to 'public' as $f$
  select vendor_agency_id from public.profiles where id = auth.uid();
$f$;

create table if not exists public.partner_agreements (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.vendor_agencies(id) on delete cascade,
  version text not null,
  title text not null,
  body text not null,
  commission_pct numeric(5,2) not null check (commission_pct > 0 and commission_pct <= 20),
  guarantee_days integer not null check (guarantee_days between 1 and 365),
  status text not null default 'sent' check (status in ('sent', 'accepted', 'withdrawn')),
  sent_by uuid references public.profiles(id),
  sent_at timestamptz not null default now(),
  accepted_by uuid references public.profiles(id),
  accepted_name text,
  accepted_at timestamptz,
  accepted_ip text
);
create unique index if not exists partner_agreements_one_open on public.partner_agreements (agency_id) where status = 'sent';
create index if not exists partner_agreements_agency on public.partner_agreements (agency_id, sent_at desc);

alter table public.partner_agreements enable row level security;
drop policy if exists "admin reads agreements" on public.partner_agreements;
create policy "admin reads agreements" on public.partner_agreements
  for select using (coalesce(public.current_user_role(), '') = 'admin');
drop policy if exists "partner reads own agreements" on public.partner_agreements;
create policy "partner reads own agreements" on public.partner_agreements
  for select using (agency_id = public.my_vendor_agency_id());

-- Admin sends (or re-sends) an agreement. The wording is stored as it was sent, so later edits never change what was agreed.
create or replace function public.admin_send_partner_agreement(
  p_agency_id uuid, p_version text, p_title text, p_body text, p_commission numeric, p_guarantee integer
) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  a record; v_id uuid;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can send an agreement.'; end if;
  select * into a from public.vendor_agencies where id = p_agency_id;
  if a.id is null then raise exception 'Partner not found.'; end if;
  if exists (select 1 from public.partner_agreements where agency_id = a.id and status = 'accepted' and version = p_version) then
    raise exception 'This partner has already accepted this version of the agreement.';
  end if;
  update public.partner_agreements set status = 'withdrawn' where agency_id = a.id and status = 'sent';
  insert into public.partner_agreements (agency_id, version, title, body, commission_pct, guarantee_days, sent_by)
  values (a.id, p_version, p_title, p_body, p_commission, p_guarantee, auth.uid())
  returning id into v_id;
  insert into public.notifications (user_id, type, title, body, link)
  select p.id, 'partner_agreement', 'Please review and accept the StaffAnchor partner agreement', null, '/vendor/agreement'
  from public.profiles p where p.vendor_agency_id = a.id and p.role = 'freelancer';
  return jsonb_build_object('id', v_id, 'agency_name', a.name, 'contact_name', a.contact_name, 'contact_email', a.contact_email);
end $f$;

create or replace function public.admin_withdraw_partner_agreement(p_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $f$
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can withdraw an agreement.'; end if;
  update public.partner_agreements set status = 'withdrawn' where id = p_id and status = 'sent';
  if not found then raise exception 'Only an agreement that is waiting for acceptance can be withdrawn.'; end if;
end $f$;

-- The partner accepts by typing their name. The server passes the address they came from.
create or replace function public.partner_accept_agreement(p_id uuid, p_name text, p_ip text default null)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare
  ag record; me record;
begin
  if coalesce(public.current_user_role(), '') <> 'freelancer' then raise exception 'Only partner accounts can accept the agreement.'; end if;
  select * into me from public.profiles where id = auth.uid();
  select * into ag from public.partner_agreements where id = p_id for update;
  if ag.id is null or ag.agency_id is distinct from me.vendor_agency_id then raise exception 'Agreement not found.'; end if;
  if ag.status <> 'sent' then raise exception 'This agreement is no longer waiting for acceptance.'; end if;
  if length(btrim(coalesce(p_name, ''))) < 3 then raise exception 'Type your full name to accept.'; end if;
  update public.partner_agreements
    set status = 'accepted', accepted_by = auth.uid(), accepted_name = btrim(p_name), accepted_at = now(), accepted_ip = nullif(left(coalesce(p_ip, ''), 80), '')
    where id = ag.id;
  insert into public.notifications (user_id, type, title, body, link)
  select a.id, 'partner_agreement_accepted', btrim(p_name) || ' accepted the partner agreement', null, '/partners?view=onboarding'
  from public.profiles a where a.role = 'admin';
end $f$;

-- One row per partner: where they are in onboarding and what they have done since.
create or replace function public.admin_partner_overview()
returns table(
  agency_id uuid, agency_name text, contact_name text, contact_email text, agency_status text,
  invited_at timestamptz, activated_at timestamptz, commission_percentage numeric, signed_up_people integer,
  linkedin_url text, agreement_id uuid, agreement_status text, agreement_sent_at timestamptz,
  agreement_accepted_at timestamptz, agreement_accepted_name text,
  pending_role_applications integer, active_roles integer, candidates_submitted integer, last_submission_at timestamptz
) language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can see the partner overview.'; end if;
  return query
  select va.id, va.name, va.contact_name, va.contact_email, va.status, va.invited_at, va.activated_at, va.commission_percentage,
         (select count(*)::integer from public.profiles p where p.vendor_agency_id = va.id and p.role = 'freelancer'),
         (select x.linkedin_url from public.vendor_applications x where x.vendor_agency_id = va.id order by x.created_at desc limit 1),
         ag.id, ag.status, ag.sent_at, ag.accepted_at, ag.accepted_name,
         (select count(*)::integer from public.partner_role_applications r join public.profiles p on p.id = r.partner_id where p.vendor_agency_id = va.id and r.status = 'applied'),
         (select count(*)::integer from public.mandate_assignments m join public.profiles p on p.id = m.freelancer_id where p.vendor_agency_id = va.id),
         (select count(*)::integer from public.candidate_mandate_links l join public.profiles p on p.id = l.added_by where p.vendor_agency_id = va.id and p.role = 'freelancer'),
         (select max(l.created_at) from public.candidate_mandate_links l join public.profiles p on p.id = l.added_by where p.vendor_agency_id = va.id and p.role = 'freelancer')
  from public.vendor_agencies va
  left join lateral (select * from public.partner_agreements g where g.agency_id = va.id and g.status <> 'withdrawn' order by g.sent_at desc limit 1) ag on true
  order by va.created_at desc;
end $f$;

-- Candidates partners have sent in. They are ordinary candidates in the main database; this is just the partner view of them.
create or replace function public.admin_partner_candidates(p_limit integer default 200)
returns table(
  candidate_id uuid, candidate_name text, job_title text, employer text, partner_name text, agency_name text,
  mandate_id uuid, role_title text, stage text, submitted_at timestamptz
) language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can see partner candidates.'; end if;
  return query
  select c.id, c.full_name, c.current_job_title, c.current_employer, coalesce(p.full_name, p.email), va.name,
         m.id, m.role_title, l.stage, l.created_at
  from public.candidate_mandate_links l
  join public.profiles p on p.id = l.added_by and p.role = 'freelancer'
  join public.candidates c on c.id = l.candidate_id
  join public.mandates m on m.id = l.mandate_id
  left join public.vendor_agencies va on va.id = p.vendor_agency_id
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $f$;

revoke all on function public.my_vendor_agency_id() from public, anon;
revoke all on function public.admin_send_partner_agreement(uuid, text, text, text, numeric, integer) from public, anon;
revoke all on function public.admin_withdraw_partner_agreement(uuid) from public, anon;
revoke all on function public.partner_accept_agreement(uuid, text, text) from public, anon;
revoke all on function public.admin_partner_overview() from public, anon;
revoke all on function public.admin_partner_candidates(integer) from public, anon;
grant execute on function public.my_vendor_agency_id() to authenticated;
grant execute on function public.admin_send_partner_agreement(uuid, text, text, text, numeric, integer) to authenticated;
grant execute on function public.admin_withdraw_partner_agreement(uuid) to authenticated;
grant execute on function public.partner_accept_agreement(uuid, text, text) to authenticated;
grant execute on function public.admin_partner_overview() to authenticated;
grant execute on function public.admin_partner_candidates(integer) to authenticated;
