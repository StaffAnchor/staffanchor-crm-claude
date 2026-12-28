-- Partner payout details: legal name, PAN, GSTIN, address and bank account, collected after a partner is approved.
-- Sensitive, so:
--   * the table has row level security on and NO policies: nobody can read or write it directly, not partners, not admins.
--   * partners go through partner_save_payout / partner_my_payout (the latter returns a masked copy: PAN and account number mostly hidden).
--   * only an admin can read the full details, through admin_get_partner_payout, and every read is written to an access log.
--   * one account on file per partner company. After an admin verifies it, a partner cannot overwrite it: a change is stored as a
--     pending request and only an admin can approve it, so a hijacked login cannot quietly redirect commission to another account.

create table if not exists public.partner_payout_details (
  agency_id uuid primary key references public.vendor_agencies(id) on delete cascade,
  entity_type text not null check (entity_type in ('individual', 'company')),
  legal_name text not null,
  pan text not null,
  gstin text,
  address text not null,
  account_holder text not null,
  bank_name text not null,
  account_number text not null,
  ifsc text not null,
  status text not null default 'submitted' check (status in ('submitted', 'verified')),
  verified_at timestamptz,
  verified_by uuid,
  pending jsonb,
  pending_at timestamptz,
  submitted_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_payout_details enable row level security;

create table if not exists public.partner_payout_access_log (
  id bigint generated always as identity primary key,
  agency_id uuid not null,
  admin_id uuid,
  action text not null,
  at timestamptz not null default now()
);
alter table public.partner_payout_access_log enable row level security;

create or replace function public.partner_payout_log_guard() returns trigger language plpgsql as $f$
begin raise exception 'The access log cannot be changed.'; end $f$;
drop trigger if exists partner_payout_log_guard on public.partner_payout_access_log;
create trigger partner_payout_log_guard before update or delete on public.partner_payout_access_log for each row execute function public.partner_payout_log_guard();

-- Checks the details and returns them cleaned up, or raises a plain-English error.
create or replace function public.partner_payout_clean(
  p_entity_type text, p_legal_name text, p_pan text, p_gstin text, p_address text,
  p_account_holder text, p_bank_name text, p_account_number text, p_ifsc text
) returns jsonb language plpgsql immutable as $f$
declare
  v_pan text := upper(regexp_replace(coalesce(p_pan, ''), '\s', '', 'g'));
  v_gst text := nullif(upper(regexp_replace(coalesce(p_gstin, ''), '\s', '', 'g')), '');
  v_ifsc text := upper(regexp_replace(coalesce(p_ifsc, ''), '\s', '', 'g'));
  v_acc text := regexp_replace(coalesce(p_account_number, ''), '[\s-]', '', 'g');
begin
  if p_entity_type not in ('individual', 'company') then raise exception 'Choose whether you are an individual or a company.'; end if;
  if length(btrim(coalesce(p_legal_name, ''))) < 3 then raise exception 'Enter your legal name as it appears on your PAN.'; end if;
  if v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'That PAN does not look right. It is 10 characters, like ABCDE1234F.'; end if;
  if p_entity_type = 'individual' and substr(v_pan, 4, 1) <> 'P' then raise exception 'A personal PAN has P as its fourth letter. If you are a company, choose Company.'; end if;
  if p_entity_type = 'company' and substr(v_pan, 4, 1) = 'P' then raise exception 'That is a personal PAN. If you invoice as yourself, choose Individual.'; end if;
  if v_gst is not null and v_gst !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then raise exception 'That GSTIN does not look right. It is 15 characters.'; end if;
  if v_gst is not null and substr(v_gst, 3, 10) <> v_pan then raise exception 'The GSTIN and the PAN do not belong together. Check both.'; end if;
  if length(btrim(coalesce(p_address, ''))) < 10 then raise exception 'Enter your full address.'; end if;
  if length(btrim(coalesce(p_account_holder, ''))) < 3 then raise exception 'Enter the account holder name as it is at your bank.'; end if;
  if length(btrim(coalesce(p_bank_name, ''))) < 2 then raise exception 'Enter your bank name.'; end if;
  if v_acc !~ '^[0-9]{9,18}$' then raise exception 'The account number should be 9 to 18 digits.'; end if;
  if v_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'That IFSC does not look right. It is 11 characters, like HDFC0001234.'; end if;
  return jsonb_build_object('entity_type', p_entity_type, 'legal_name', btrim(p_legal_name), 'pan', v_pan, 'gstin', v_gst, 'address', btrim(p_address),
    'account_holder', btrim(p_account_holder), 'bank_name', btrim(p_bank_name), 'account_number', v_acc, 'ifsc', v_ifsc);
end $f$;

create or replace function public.partner_save_payout(
  p_entity_type text, p_legal_name text, p_pan text, p_gstin text, p_address text,
  p_account_holder text, p_bank_name text, p_account_number text, p_ifsc text
) returns text language plpgsql security definer set search_path to 'public' as $f$
declare
  me uuid := auth.uid(); v_agency uuid; c jsonb; cur record; v_name text;
begin
  if coalesce(public.current_user_role(), '') <> 'freelancer' then raise exception 'Only partner accounts can add payout details.'; end if;
  select vendor_agency_id, full_name into v_agency, v_name from public.profiles where id = me;
  if v_agency is null then raise exception 'Your account is not linked to a partner company yet. Ask StaffAnchor to link it.'; end if;
  c := public.partner_payout_clean(p_entity_type, p_legal_name, p_pan, p_gstin, p_address, p_account_holder, p_bank_name, p_account_number, p_ifsc);
  select * into cur from public.partner_payout_details where agency_id = v_agency for update;

  if cur.agency_id is null then
    insert into public.partner_payout_details (agency_id, entity_type, legal_name, pan, gstin, address, account_holder, bank_name, account_number, ifsc, submitted_by)
    values (v_agency, c->>'entity_type', c->>'legal_name', c->>'pan', c->>'gstin', c->>'address', c->>'account_holder', c->>'bank_name', c->>'account_number', c->>'ifsc', me);
    insert into public.notifications (user_id, type, title, body, link)
    select a.id, 'partner_payout_submitted', 'Payout details to verify', coalesce(v_name, 'A partner'), '/partners?view=onboarding' from public.profiles a where a.role = 'admin';
    return 'saved';
  elsif cur.status = 'submitted' then
    update public.partner_payout_details set entity_type = c->>'entity_type', legal_name = c->>'legal_name', pan = c->>'pan', gstin = c->>'gstin', address = c->>'address',
      account_holder = c->>'account_holder', bank_name = c->>'bank_name', account_number = c->>'account_number', ifsc = c->>'ifsc', submitted_by = me, updated_at = now()
     where agency_id = v_agency;
    return 'saved';
  else
    -- Already verified: the verified details stay in force until an admin approves this change.
    update public.partner_payout_details set pending = c, pending_at = now(), updated_at = now() where agency_id = v_agency;
    insert into public.notifications (user_id, type, title, body, link)
    select a.id, 'partner_payout_change', 'Payout details change to approve', coalesce(v_name, 'A partner'), '/partners?view=onboarding' from public.profiles a where a.role = 'admin';
    return 'change_requested';
  end if;
end $f$;

create or replace function public.partner_my_payout() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_agency uuid; d record;
begin
  if coalesce(public.current_user_role(), '') <> 'freelancer' then return null; end if;
  select vendor_agency_id into v_agency from public.profiles where id = auth.uid();
  if v_agency is null then return null; end if;
  select * into d from public.partner_payout_details where agency_id = v_agency;
  if d.agency_id is null then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object(
    'status', d.status, 'entity_type', d.entity_type, 'legal_name', d.legal_name,
    'pan_masked', 'XXXXXX' || right(d.pan, 4), 'gstin_masked', case when d.gstin is null then null else 'XXXXXXXXXXX' || right(d.gstin, 4) end,
    'address', d.address, 'account_holder', d.account_holder, 'bank_name', d.bank_name,
    'account_masked', repeat('X', greatest(length(d.account_number) - 4, 0)) || right(d.account_number, 4), 'ifsc', d.ifsc,
    'change_pending', d.pending is not null, 'verified_at', d.verified_at);
end $f$;

-- Admin board: status per partner company, no sensitive numbers.
create or replace function public.admin_payout_overview()
returns table(agency_id uuid, status text, change_pending boolean, legal_name text, account_last4 text, updated_at timestamptz)
language sql stable security definer set search_path to 'public' as $f$
  select d.agency_id, d.status, d.pending is not null, d.legal_name, right(d.account_number, 4), d.updated_at
    from public.partner_payout_details d where coalesce(public.current_user_role(), '') = 'admin';
$f$;

-- Admin: the full details (and any pending change). Every call is logged. Also says if this account number is already used by another partner.
create or replace function public.admin_get_partner_payout(p_agency_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare d record; shared text;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only admins can view payout details.'; end if;
  select * into d from public.partner_payout_details where agency_id = p_agency_id;
  if d.agency_id is null then return null; end if;
  insert into public.partner_payout_access_log (agency_id, admin_id, action) values (p_agency_id, auth.uid(), 'viewed');
  select string_agg(a.name, ', ') into shared from public.partner_payout_details o join public.vendor_agencies a on a.id = o.agency_id
   where o.agency_id <> p_agency_id and (o.account_number = d.account_number or o.pan = d.pan or (d.pending is not null and o.account_number = d.pending->>'account_number'));
  return jsonb_build_object(
    'status', d.status, 'entity_type', d.entity_type, 'legal_name', d.legal_name, 'pan', d.pan, 'gstin', d.gstin, 'address', d.address,
    'account_holder', d.account_holder, 'bank_name', d.bank_name, 'account_number', d.account_number, 'ifsc', d.ifsc,
    'verified_at', d.verified_at, 'pending', d.pending, 'pending_at', d.pending_at, 'also_used_by', shared);
end $f$;

create or replace function public.admin_decide_partner_payout(p_agency_id uuid, p_action text) returns void
language plpgsql security definer set search_path to 'public' as $f$
declare d record; p jsonb;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only admins can do this.'; end if;
  select * into d from public.partner_payout_details where agency_id = p_agency_id for update;
  if d.agency_id is null then raise exception 'No payout details on file.'; end if;
  if p_action = 'verify' then
    if d.status = 'verified' then raise exception 'Already verified.'; end if;
    update public.partner_payout_details set status = 'verified', verified_at = now(), verified_by = auth.uid(), updated_at = now() where agency_id = p_agency_id;
  elsif p_action = 'approve_change' then
    p := d.pending;
    if p is null then raise exception 'There is no change waiting.'; end if;
    update public.partner_payout_details set entity_type = p->>'entity_type', legal_name = p->>'legal_name', pan = p->>'pan', gstin = p->>'gstin', address = p->>'address',
      account_holder = p->>'account_holder', bank_name = p->>'bank_name', account_number = p->>'account_number', ifsc = p->>'ifsc',
      pending = null, pending_at = null, verified_at = now(), verified_by = auth.uid(), updated_at = now() where agency_id = p_agency_id;
  elsif p_action = 'reject_change' then
    if d.pending is null then raise exception 'There is no change waiting.'; end if;
    update public.partner_payout_details set pending = null, pending_at = null, updated_at = now() where agency_id = p_agency_id;
  else
    raise exception 'Unknown action.';
  end if;
  insert into public.partner_payout_access_log (agency_id, admin_id, action) values (p_agency_id, auth.uid(), p_action);
  insert into public.notifications (user_id, type, title, body, link)
  select pr.id, 'partner_payout_decision',
         case p_action when 'verify' then 'Your payout details are verified' when 'approve_change' then 'Your payout details change was approved' else 'Your payout details change was not approved' end,
         null, '/vendor/payout' from public.profiles pr where pr.vendor_agency_id = p_agency_id and pr.role = 'freelancer';
end $f$;

revoke all on function public.partner_payout_clean(text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.partner_save_payout(text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.partner_my_payout() from public, anon;
revoke all on function public.admin_payout_overview() from public, anon;
revoke all on function public.admin_get_partner_payout(uuid) from public, anon;
revoke all on function public.admin_decide_partner_payout(uuid, text) from public, anon;
grant execute on function public.partner_save_payout(text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.partner_my_payout() to authenticated;
grant execute on function public.admin_payout_overview() to authenticated;
grant execute on function public.admin_get_partner_payout(uuid) to authenticated;
grant execute on function public.admin_decide_partner_payout(uuid, text) to authenticated;
