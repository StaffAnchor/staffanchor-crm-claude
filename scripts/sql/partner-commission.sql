-- Partner commission tracking, plus the order-of-steps checks and the per-role partner activity view.
--
-- A commission record is created automatically when a candidate a PARTNER sent is placed. The commission % and the guarantee
-- days are copied from the partner's assignment on that role at that moment, so later edits never change what was agreed.
-- Amount = offered fixed CTC x commission %. It becomes payable only after:  joined + guarantee days passed, an admin approves it,
-- and the partner's payout details are verified. Nothing is released automatically: if the candidate leaves or is pulled back,
-- the record goes on hold and an admin decides. Money never moves from here; "mark paid" only records a payment made elsewhere.

create table if not exists public.partner_commissions (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null unique,
  mandate_id uuid not null,
  candidate_id uuid not null,
  candidate_name text,
  role_title text,
  partner_id uuid not null,
  agency_id uuid,
  commission_pct numeric not null check (commission_pct > 0 and commission_pct <= 50),
  guarantee_days integer not null check (guarantee_days between 1 and 365),
  annual_ctc numeric,
  amount numeric,
  joined_on date,
  eligible_on date,
  held boolean not null default false,
  held_auto boolean not null default false,
  hold_reason text,
  cancelled_at timestamptz,
  cancel_reason text,
  approved_at timestamptz,
  approved_by uuid,
  paid_on date,
  paid_by uuid,
  payment_reference text,
  amount_paid numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_commissions enable row level security;
create index if not exists partner_commissions_partner_idx on public.partner_commissions (partner_id);
create index if not exists partner_commissions_agency_idx on public.partner_commissions (agency_id);

create table if not exists public.partner_commission_events (
  id bigint generated always as identity primary key,
  commission_id uuid not null,
  actor uuid,
  action text not null,
  note text,
  at timestamptz not null default now()
);
alter table public.partner_commission_events enable row level security;

create or replace function public.partner_commission_events_guard() returns trigger language plpgsql as $f$
begin raise exception 'The commission history cannot be changed.'; end $f$;
drop trigger if exists partner_commission_events_guard on public.partner_commission_events;
create trigger partner_commission_events_guard before update or delete on public.partner_commission_events
  for each row execute function public.partner_commission_events_guard();

-- Money records are not edited by hand: only the functions below change them.
create or replace function public.partner_commissions_no_delete() returns trigger language plpgsql as $f$
begin raise exception 'Commission records cannot be deleted. Cancel it instead.'; end $f$;
drop trigger if exists partner_commissions_no_delete on public.partner_commissions;
create trigger partner_commissions_no_delete before delete on public.partner_commissions
  for each row execute function public.partner_commissions_no_delete();

create or replace function public.partner_commission_status(c public.partner_commissions) returns text
language sql stable as $f$
  select case
    when c.cancelled_at is not null then 'cancelled'
    when c.paid_on is not null then 'paid'
    when c.held then 'on_hold'
    when c.joined_on is null then 'awaiting_joining'
    when current_date < c.eligible_on then 'guarantee_active'
    when c.approved_at is null then 'awaiting_approval'
    else 'approved'
  end
$f$;

-- Keeps the commission record in step with the placement.
create or replace function public.fn_partner_commission_sync() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare
  c public.partner_commissions;
  m record; a record;
  v_pct numeric; v_days integer; v_doj date; v_ctc numeric; v_amt numeric; v_eligible date;
  v_left boolean; v_cand text; v_title text; v_agency uuid; v_id uuid;
begin
  if new.added_by is null then return new; end if;
  if not exists (select 1 from public.profiles where id = new.added_by and role = 'freelancer') then return new; end if;

  v_left := new.stage <> 'placed' or new.dropped_at is not null or coalesce(new.join_status, '') = 'did_not_join';
  v_doj := new.date_of_joining;
  v_ctc := new.offered_fixed_ctc;
  select * into c from public.partner_commissions where link_id = new.id for update;
  select * into m from public.mandates where id = new.mandate_id;
  v_title := public.public_text(m.role_title, m.client_name, m.private_terms);
  select full_name into v_cand from public.candidates where id = new.candidate_id;

  if c.id is null then
    if v_left then return new; end if;
    select commission_percentage_override as pct, guarantee_days as days into a
      from public.mandate_assignments where mandate_id = new.mandate_id and freelancer_id = new.added_by;
    v_pct := coalesce(a.pct, m.partner_commission_pct);
    v_days := coalesce(a.days, m.partner_guarantee_days);
    if v_pct is null or v_days is null then
      insert into public.notifications (user_id, type, title, body, link)
      select p.id, 'partner_commission_terms_missing', 'A partner candidate was placed but the role has no partner terms',
             coalesce(v_cand, 'A candidate') || ' for ' || coalesce(m.role_title, 'a role') || ': no commission was recorded.', '/partners?view=commissions'
        from public.profiles p where p.role = 'admin';
      return new;
    end if;
    select vendor_agency_id into v_agency from public.profiles where id = new.added_by;
    v_amt := case when v_ctc is not null then round(v_ctc * v_pct / 100) end;
    v_eligible := case when v_doj is not null then v_doj + v_days end;
    insert into public.partner_commissions (link_id, mandate_id, candidate_id, candidate_name, role_title, partner_id, agency_id,
                                            commission_pct, guarantee_days, annual_ctc, amount, joined_on, eligible_on)
    values (new.id, new.mandate_id, new.candidate_id, v_cand, m.role_title, new.added_by, v_agency, v_pct, v_days, v_ctc, v_amt, v_doj, v_eligible)
    returning id into v_id;
    insert into public.partner_commission_events (commission_id, actor, action, note)
    values (v_id, auth.uid(), 'created', v_pct || '% of CTC, ' || v_days || '-day guarantee');
    insert into public.notifications (user_id, type, title, body, link)
    select pr.id, 'partner_commission', coalesce(v_cand, 'A candidate you sent') || ' was placed for ' || v_title,
           case when v_doj is null then 'We will track your commission once the joining date is set.'
                else 'Guarantee period ends ' || to_char(v_eligible, 'DD Mon YYYY') || '.' end,
           '/vendor/commissions'
      from public.profiles pr where pr.role = 'freelancer' and (pr.id = new.added_by or (v_agency is not null and pr.vendor_agency_id = v_agency));
    return new;
  end if;

  if c.cancelled_at is not null then return new; end if;

  if c.paid_on is not null then
    if v_left and not exists (select 1 from public.partner_commission_events where commission_id = c.id and action = 'left_after_payment') then
      insert into public.partner_commission_events (commission_id, actor, action, note) values (c.id, auth.uid(), 'left_after_payment', 'Candidate left or was pulled back after the commission was paid');
      insert into public.notifications (user_id, type, title, body, link)
      select p.id, 'partner_commission_left', coalesce(c.candidate_name, 'A candidate') || ' left after the commission was already paid',
             'Decide whether anything needs to be recovered from the partner.', '/partners?view=commissions' from public.profiles p where p.role = 'admin';
    end if;
    return new;
  end if;

  if c.approved_at is not null then
    if (v_doj is distinct from c.joined_on or v_ctc is distinct from c.annual_ctc) and not c.held then
      update public.partner_commissions set held = true, held_auto = true, hold_reason = 'The joining date or CTC changed after this was approved.', updated_at = now() where id = c.id;
      insert into public.partner_commission_events (commission_id, actor, action, note) values (c.id, auth.uid(), 'auto_hold', 'Joining date or CTC changed after approval');
      insert into public.notifications (user_id, type, title, body, link)
      select p.id, 'partner_commission_hold', coalesce(c.candidate_name, 'A candidate') || ': commission put on hold',
             'The joining date or CTC changed after approval. Please check it.', '/partners?view=commissions' from public.profiles p where p.role = 'admin';
    end if;
  elsif v_doj is distinct from c.joined_on or v_ctc is distinct from c.annual_ctc then
    v_amt := case when v_ctc is not null then round(v_ctc * c.commission_pct / 100) end;
    v_eligible := case when v_doj is not null then v_doj + c.guarantee_days end;
    update public.partner_commissions set annual_ctc = v_ctc, amount = v_amt, joined_on = v_doj, eligible_on = v_eligible, updated_at = now() where id = c.id;
    insert into public.partner_commission_events (commission_id, actor, action, note)
    values (c.id, auth.uid(), 'updated', 'Joining ' || coalesce(v_doj::text, 'not set') || ', CTC ' || coalesce(v_ctc::text, 'not set'));
    if c.joined_on is null and v_doj is not null then
      insert into public.notifications (user_id, type, title, body, link)
      select pr.id, 'partner_commission', 'Guarantee period started for ' || coalesce(c.candidate_name, 'your candidate'),
             'It ends ' || to_char(v_eligible, 'DD Mon YYYY') || '. Your commission can be approved after that.', '/vendor/commissions'
        from public.profiles pr where pr.role = 'freelancer' and (pr.id = c.partner_id or (c.agency_id is not null and pr.vendor_agency_id = c.agency_id));
    end if;
  end if;

  if v_left and not c.held then
    update public.partner_commissions set held = true, held_auto = true, hold_reason = 'The candidate left, did not join, or was pulled back.', updated_at = now() where id = c.id;
    insert into public.partner_commission_events (commission_id, actor, action, note) values (c.id, auth.uid(), 'auto_hold', 'Candidate left, did not join, or was pulled back');
    insert into public.notifications (user_id, type, title, body, link)
    select p.id, 'partner_commission_hold', coalesce(c.candidate_name, 'A candidate') || ' left: commission put on hold',
           'Decide whether the guarantee failed or the case is resolved.', '/partners?view=commissions' from public.profiles p where p.role = 'admin';
  end if;
  return new;
end $f$;

drop trigger if exists partner_commission_sync on public.candidate_mandate_links;
create trigger partner_commission_sync
  after insert or update of stage, date_of_joining, offered_fixed_ctc, dropped_at, join_status, added_by on public.candidate_mandate_links
  for each row execute function public.fn_partner_commission_sync();

-- If the placement row itself is removed, the commission is held, never silently lost.
create or replace function public.fn_partner_commission_link_deleted() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare r record;
begin
  for r in select id, candidate_name from public.partner_commissions where link_id = old.id and paid_on is null and cancelled_at is null and not held loop
    update public.partner_commissions set held = true, held_auto = true, hold_reason = 'The candidate was removed from this role.', updated_at = now() where id = r.id;
    insert into public.partner_commission_events (commission_id, actor, action, note) values (r.id, auth.uid(), 'auto_hold', 'Candidate removed from the role');
    insert into public.notifications (user_id, type, title, body, link)
    select p.id, 'partner_commission_hold', coalesce(r.candidate_name, 'A candidate') || ' was removed from the role: commission put on hold',
           'Decide whether to cancel it.', '/partners?view=commissions' from public.profiles p where p.role = 'admin';
  end loop;
  return old;
end $f$;
drop trigger if exists partner_commission_link_deleted on public.candidate_mandate_links;
create trigger partner_commission_link_deleted after delete on public.candidate_mandate_links
  for each row execute function public.fn_partner_commission_link_deleted();

-- What a partner sees about their own commissions (their company's, when several people share one).
create or replace function public.partner_my_commissions()
returns table(id uuid, role_title text, candidate_name text, status text, commission_pct numeric, guarantee_days integer, annual_ctc numeric,
              amount numeric, joined_on date, eligible_on date, days_left integer, paid_on date, payment_reference text, created_at timestamptz)
language sql stable security definer set search_path to 'public' as $f$
  select pc.id, coalesce(public.public_text(m.role_title, m.client_name, m.private_terms), pc.role_title), pc.candidate_name,
         public.partner_commission_status(pc), pc.commission_pct, pc.guarantee_days, pc.annual_ctc, pc.amount, pc.joined_on, pc.eligible_on,
         case when pc.eligible_on is null then null else greatest(0, pc.eligible_on - current_date) end,
         pc.paid_on, pc.payment_reference, pc.created_at
    from public.partner_commissions pc
    left join public.mandates m on m.id = pc.mandate_id
   where coalesce(public.current_user_role(), '') = 'freelancer'
     and (pc.partner_id = auth.uid()
          or (pc.agency_id is not null and pc.agency_id = (select vendor_agency_id from public.profiles where id = auth.uid())))
   order by pc.created_at desc;
$f$;

create or replace function public.admin_partner_commissions()
returns table(id uuid, mandate_id uuid, role_title text, client_name text, candidate_id uuid, candidate_name text, partner_name text, agency_id uuid,
              agency_name text, status text, commission_pct numeric, guarantee_days integer, annual_ctc numeric, amount numeric, joined_on date,
              eligible_on date, hold_reason text, held_auto boolean, approved_at timestamptz, paid_on date, payment_reference text,
              cancel_reason text, payout_status text, created_at timestamptz)
language sql stable security definer set search_path to 'public' as $f$
  select pc.id, pc.mandate_id, coalesce(m.role_title, pc.role_title), m.client_name, pc.candidate_id, pc.candidate_name,
         coalesce(p.full_name, p.email), pc.agency_id, va.name, public.partner_commission_status(pc), pc.commission_pct, pc.guarantee_days,
         pc.annual_ctc, pc.amount, pc.joined_on, pc.eligible_on, pc.hold_reason, pc.held_auto, pc.approved_at, pc.paid_on, pc.payment_reference,
         pc.cancel_reason, coalesce((select d.status from public.partner_payout_details d where d.agency_id = pc.agency_id), 'none'), pc.created_at
    from public.partner_commissions pc
    left join public.mandates m on m.id = pc.mandate_id
    left join public.profiles p on p.id = pc.partner_id
    left join public.vendor_agencies va on va.id = pc.agency_id
   where coalesce(public.current_user_role(), '') = 'admin'
   order by pc.created_at desc;
$f$;

-- How many commissions need the admin (guarantee finished and waiting for approval, or on hold). Used for the menu badge.
create or replace function public.admin_commission_attention() returns integer
language sql stable security definer set search_path to 'public' as $f$
  select case when coalesce(public.current_user_role(), '') = 'admin' then
    (select count(*)::int from public.partner_commissions pc where public.partner_commission_status(pc) in ('awaiting_approval', 'on_hold'))
  else 0 end
$f$;

create or replace function public.admin_decide_partner_commission(
  p_id uuid, p_action text, p_note text default null, p_reference text default null, p_paid_on date default null
) returns void language plpgsql security definer set search_path to 'public' as $f$
declare
  c public.partner_commissions; v_status text; v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ref text := nullif(btrim(coalesce(p_reference, '')), ''); m record; v_title text; v_payout text;
  v_msg_title text; v_msg_body text;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can decide on a commission.'; end if;
  select * into c from public.partner_commissions where id = p_id for update;
  if c.id is null then raise exception 'Commission not found.'; end if;
  v_status := public.partner_commission_status(c);
  if v_status = 'paid' then raise exception 'This commission has already been paid.'; end if;
  if v_status = 'cancelled' then raise exception 'This commission was cancelled.'; end if;
  select * into m from public.mandates where id = c.mandate_id;
  v_title := coalesce(public.public_text(m.role_title, m.client_name, m.private_terms), c.role_title, 'the role');

  if p_action = 'approve' then
    if v_status <> 'awaiting_approval' then raise exception 'A commission can only be approved after the guarantee period is complete and while it is not on hold.'; end if;
    if c.amount is null then raise exception 'Record the offered CTC on the placement first, so the amount can be worked out.'; end if;
    update public.partner_commissions set approved_at = now(), approved_by = auth.uid(), updated_at = now() where id = c.id;
    v_msg_title := 'Your commission for ' || coalesce(c.candidate_name, 'your candidate') || ' is approved for payment';
    v_msg_body := 'Role: ' || v_title || '.';
  elsif p_action = 'hold' then
    if v_note is null or length(v_note) < 3 then raise exception 'Write why it is being put on hold.'; end if;
    if c.held then raise exception 'It is already on hold.'; end if;
    update public.partner_commissions set held = true, held_auto = false, hold_reason = v_note, updated_at = now() where id = c.id;
    v_msg_title := 'Your commission for ' || coalesce(c.candidate_name, 'your candidate') || ' is on hold';
    v_msg_body := 'StaffAnchor will update you.';
  elsif p_action = 'release' then
    if not c.held then raise exception 'It is not on hold.'; end if;
    if v_note is null or length(v_note) < 3 then raise exception 'Write how this was resolved.'; end if;
    update public.partner_commissions set held = false, held_auto = false, hold_reason = null, updated_at = now() where id = c.id;
    v_msg_title := 'Your commission for ' || coalesce(c.candidate_name, 'your candidate') || ' is back on track';
    v_msg_body := 'The hold was lifted.';
  elsif p_action = 'cancel' then
    if v_note is null or length(v_note) < 3 then raise exception 'Write why it is being cancelled.'; end if;
    update public.partner_commissions set cancelled_at = now(), cancel_reason = v_note, updated_at = now() where id = c.id;
    v_msg_title := 'Your commission for ' || coalesce(c.candidate_name, 'your candidate') || ' was cancelled';
    v_msg_body := v_note;
  elsif p_action = 'mark_paid' then
    if v_status <> 'approved' then raise exception 'Approve the commission first. It can be paid only after approval.'; end if;
    if v_ref is null or length(v_ref) < 3 then raise exception 'Enter the payment reference (for example the bank transfer number).'; end if;
    if p_paid_on is null or p_paid_on > current_date then raise exception 'Enter the date the payment was made. It cannot be in the future.'; end if;
    select d.status into v_payout from public.partner_payout_details d where d.agency_id = c.agency_id;
    if v_payout is distinct from 'verified' then raise exception 'The partner''s payout details are not verified yet. Verify them under Onboarding first.'; end if;
    update public.partner_commissions set paid_on = p_paid_on, paid_by = auth.uid(), payment_reference = v_ref, amount_paid = c.amount, updated_at = now() where id = c.id;
    v_msg_title := 'Payment sent for ' || coalesce(c.candidate_name, 'your candidate');
    v_msg_body := 'Reference ' || v_ref || '.';
  else
    raise exception 'Unknown action.';
  end if;

  insert into public.partner_commission_events (commission_id, actor, action, note)
  values (c.id, auth.uid(), p_action, coalesce(v_note, v_ref));
  insert into public.notifications (user_id, type, title, body, link)
  select pr.id, 'partner_commission', v_msg_title, v_msg_body, '/vendor/commissions'
    from public.profiles pr where pr.role = 'freelancer' and (pr.id = c.partner_id or (c.agency_id is not null and pr.vendor_agency_id = c.agency_id));
end $f$;

-- Order of steps. A partner cannot send candidates before accepting the agreement, nor to a role that is closed or no longer open to partners.
create or replace function public.partner_submissions_gate() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare m record; v_agency uuid;
begin
  select * into m from public.mandates where id = new.mandate_id;
  if m.id is null or m.status <> 'open' or coalesce(m.is_archived, false) or m.partner_visibility = 'internal' then
    raise exception 'This role is not taking new candidates from partners right now.';
  end if;
  select vendor_agency_id into v_agency from public.profiles where id = new.partner_id;
  if v_agency is null or not exists (select 1 from public.partner_agreements where agency_id = v_agency and status = 'accepted') then
    raise exception 'Please accept the partner agreement before sending candidates.';
  end if;
  return new;
end $f$;
drop trigger if exists partner_submissions_gate on public.partner_submissions;
create trigger partner_submissions_gate before insert on public.partner_submissions
  for each row execute function public.partner_submissions_gate();

-- Approving a role request now needs the agreement accepted first.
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
  if p_approve and (p.vendor_agency_id is null or not exists (select 1 from public.partner_agreements ag where ag.agency_id = p.vendor_agency_id and ag.status = 'accepted')) then
    raise exception 'Send the partner agreement and wait for them to accept it before approving them for a role. You can send it under Onboarding.';
  end if;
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

-- Who is working on each role and what they have sent (admin).
create or replace function public.admin_partner_role_activity()
returns table(mandate_id uuid, partner_id uuid, partner_name text, agency_name text, sent integer, with_client integer, interviewing integer, placed integer, waiting_review integer)
language sql stable security definer set search_path to 'public' as $f$
  select ma.mandate_id, ma.freelancer_id, coalesce(p.full_name, p.email), va.name,
         count(l.id)::int,
         (count(l.id) filter (where l.stage in ('submitted', 'client_shortlisted', 'client_interview', 'placed')))::int,
         (count(l.id) filter (where l.stage = 'client_interview'))::int,
         (count(l.id) filter (where l.stage = 'placed' and l.dropped_at is null))::int,
         (select count(*)::int from public.partner_submissions s where s.mandate_id = ma.mandate_id and s.partner_id = ma.freelancer_id and s.outcome = 'needs_review')
    from public.mandate_assignments ma
    join public.profiles p on p.id = ma.freelancer_id and p.role = 'freelancer'
    left join public.vendor_agencies va on va.id = p.vendor_agency_id
    left join public.candidate_mandate_links l on l.mandate_id = ma.mandate_id and l.added_by = ma.freelancer_id
   where coalesce(public.current_user_role(), '') = 'admin'
   group by ma.mandate_id, ma.freelancer_id, p.full_name, p.email, va.name;
$f$;

revoke all on function public.partner_commission_status(public.partner_commissions) from public, anon;
revoke all on function public.partner_my_commissions() from public, anon;
revoke all on function public.admin_partner_commissions() from public, anon;
revoke all on function public.admin_commission_attention() from public, anon;
revoke all on function public.admin_decide_partner_commission(uuid, text, text, text, date) from public, anon;
revoke all on function public.admin_partner_role_activity() from public, anon;
revoke all on function public.fn_partner_commission_sync() from public, anon, authenticated;
revoke all on function public.fn_partner_commission_link_deleted() from public, anon, authenticated;
revoke all on function public.partner_submissions_gate() from public, anon, authenticated;
grant execute on function public.partner_commission_status(public.partner_commissions) to authenticated;
grant execute on function public.partner_my_commissions() to authenticated;
grant execute on function public.admin_partner_commissions() to authenticated;
grant execute on function public.admin_commission_attention() to authenticated;
grant execute on function public.admin_decide_partner_commission(uuid, text, text, text, date) to authenticated;
grant execute on function public.admin_partner_role_activity() to authenticated;
