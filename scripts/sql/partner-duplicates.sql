-- Duplicate check for candidates sent in by partners.
-- Before: a partner's submission always created a new candidate (a person already in our database made the save fail with a database
-- error, and phone numbers were never compared). Now every submission is matched on email and phone first, and every attempt is
-- recorded in an append-only ledger (partner_submissions).
--
--   Not in our database, nobody sent them for this role   -> accepted, candidate created and added to the role
--   Same role, already sent (by this or another partner)  -> rejected as a duplicate
--   Already in our database, or sent earlier for another role by someone else -> held for the admin to review; no ownership moves
--   This partner's own earlier candidate, for another role -> accepted (they brought them first)

create or replace function public.norm_email(t text) returns text language sql immutable as $f$
  select nullif(lower(btrim(coalesce(t, ''))), '')
$f$;

-- Last 10 digits; shorter numbers are too ambiguous to match on.
create or replace function public.norm_phone(t text) returns text language sql immutable as $f$
  select case when length(regexp_replace(coalesce(t, ''), '\D', '', 'g')) >= 10 then right(regexp_replace(t, '\D', '', 'g'), 10) end
$f$;

create index if not exists candidates_email_norm_idx on public.candidates (lower(btrim(email)));
create index if not exists candidates_phone_norm_idx on public.candidates (public.norm_phone(phone)) where phone_hold = false;

create sequence if not exists public.partner_submission_seq start 1001;

create table if not exists public.partner_submissions (
  id uuid primary key default gen_random_uuid(),
  submission_code text not null unique default ('PS-' || nextval('public.partner_submission_seq')),
  partner_id uuid not null,
  agency_id uuid,
  mandate_id uuid not null,
  full_name text not null,
  email text,
  phone text,
  resume_file_url text,
  current_location text,
  total_experience_years numeric,
  current_employer text,
  current_job_title text,
  note text,
  email_key text,
  phone_key text,
  outcome text not null check (outcome in ('accepted', 'duplicate_rejected', 'needs_review', 'approved', 'declined')),
  match_kind text check (match_kind in ('same_partner_same_role', 'same_role_other_partner', 'in_database', 'other_partner_other_role', 'own_earlier_submission')),
  matched_candidate_id uuid,
  candidate_id uuid,
  match_snapshot jsonb,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index if not exists partner_submissions_email_key on public.partner_submissions (email_key);
create index if not exists partner_submissions_phone_key on public.partner_submissions (phone_key);
create index if not exists partner_submissions_mandate on public.partner_submissions (mandate_id, outcome);
create index if not exists partner_submissions_review on public.partner_submissions (outcome) where outcome = 'needs_review';

-- Immutable ledger: rows are never deleted, and the only things that change afterwards are the admin's decision fields.
create or replace function public.partner_submissions_guard() returns trigger language plpgsql as $f$
begin
  if tg_op = 'DELETE' then raise exception 'Partner submissions cannot be deleted.'; end if;
  if (to_jsonb(new) - 'outcome' - 'candidate_id' - 'decided_by' - 'decided_at' - 'decision_note')
     is distinct from (to_jsonb(old) - 'outcome' - 'candidate_id' - 'decided_by' - 'decided_at' - 'decision_note') then
    raise exception 'A recorded submission cannot be changed.';
  end if;
  if new.outcome is distinct from old.outcome and old.outcome <> 'needs_review' then
    raise exception 'This submission has already been decided.';
  end if;
  return new;
end $f$;
drop trigger if exists partner_submissions_guard on public.partner_submissions;
create trigger partner_submissions_guard before update or delete on public.partner_submissions
  for each row execute function public.partner_submissions_guard();

alter table public.partner_submissions enable row level security;
drop policy if exists "admin reads partner submissions" on public.partner_submissions;
create policy "admin reads partner submissions" on public.partner_submissions
  for select using (coalesce(public.current_user_role(), '') = 'admin');

create or replace function public.partner_submit_candidate(
  p_mandate_id uuid, p_full_name text, p_email text, p_phone text default null, p_resume_file_url text default null,
  p_current_location text default null, p_total_experience_years numeric default null, p_current_employer text default null,
  p_current_job_title text default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare
  me uuid := auth.uid();
  v_agency uuid; v_cap integer; v_used integer;
  ek text := public.norm_email(p_email);
  pk text := public.norm_phone(p_phone);
  v_name text := btrim(coalesce(p_full_name, ''));
  prior record; linked record; matched uuid; v_kind text; v_snap jsonb; v_cand uuid; v_code text; v_title text;
  dup_msg text; v_owner boolean;
begin
  if coalesce(public.current_user_role(), '') <> 'freelancer' then raise exception 'Only partner accounts can submit candidates.'; end if;
  if not exists (select 1 from public.mandate_assignments where mandate_id = p_mandate_id and freelancer_id = me) then
    raise exception 'You are not assigned to this mandate.';
  end if;
  if length(v_name) < 2 then raise exception 'Please enter the candidate''s name.'; end if;
  if ek is null or ek !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'Please enter a valid email address for the candidate.'; end if;

  select vendor_agency_id into v_agency from public.profiles where id = me;
  select role_title into v_title from public.mandates where id = p_mandate_id;

  select partner_max_submissions into v_cap from public.mandates where id = p_mandate_id;
  if v_cap is not null then
    select (select count(*) from public.candidate_mandate_links l join public.profiles lp on lp.id = l.added_by and lp.role = 'freelancer' where l.mandate_id = p_mandate_id)
         + (select count(*) from public.partner_submissions where mandate_id = p_mandate_id and outcome = 'needs_review')
      into v_used;
    if v_used >= v_cap then raise exception 'This role has reached the number of candidates partners can submit.'; end if;
  end if;

  -- Did this partner bring the person first (for any role)? Then someone else's pending request does not block them.
  v_owner := exists (select 1 from public.partner_submissions o where o.partner_id = me and o.outcome in ('accepted', 'approved')
                      and (o.email_key = ek or (pk is not null and o.phone_key = pk)));

  -- 1. Already sent for this role through the ledger (by this partner or another).
  select s.* into prior from public.partner_submissions s
   where s.mandate_id = p_mandate_id and s.outcome in ('accepted', 'needs_review', 'approved')
     and not (v_owner and s.partner_id <> me and s.outcome = 'needs_review')
     and (s.email_key = ek or (pk is not null and s.phone_key = pk))
   order by (s.partner_id = me) desc, s.created_at limit 1;
  if found then
    dup_msg := case when prior.partner_id = me then 'You have already submitted this candidate for this role.' else 'This candidate has already been submitted for this role.' end;
    insert into public.partner_submissions (partner_id, agency_id, mandate_id, full_name, email, phone, resume_file_url, current_location, total_experience_years, current_employer, current_job_title, note, email_key, phone_key, outcome, match_kind, matched_candidate_id, match_snapshot)
    values (me, v_agency, p_mandate_id, v_name, btrim(p_email), nullif(btrim(coalesce(p_phone, '')), ''), p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, p_note, ek, pk, 'duplicate_rejected',
            case when prior.partner_id = me then 'same_partner_same_role' else 'same_role_other_partner' end, prior.candidate_id,
            jsonb_build_object('original_code', prior.submission_code, 'original_at', prior.created_at, 'original_partner_id', prior.partner_id))
    returning submission_code into v_code;
    return jsonb_build_object('result', 'duplicate', 'code', v_code, 'message', dup_msg);
  end if;

  -- 2. Match against everyone already in our database (email, then phone). Numbers on hold are never matched on.
  select coalesce(c.duplicate_of, c.id) into matched from public.candidates c
   where lower(btrim(c.email)) = ek
      or (pk is not null and c.phone_hold = false and (public.norm_phone(c.phone) = pk or exists (select 1 from unnest(c.alt_phones) a where public.norm_phone(a) = pk)))
   order by (lower(btrim(c.email)) = ek) desc, c.created_at limit 1;

  if matched is not null then
    -- Already on this role, added by a partner before the ledger existed: also a duplicate.
    select l.added_by, p.role as added_role into linked from public.candidate_mandate_links l left join public.profiles p on p.id = l.added_by
     where l.candidate_id = matched and l.mandate_id = p_mandate_id limit 1;
    if found and linked.added_role = 'freelancer' then
      dup_msg := case when linked.added_by = me then 'You have already submitted this candidate for this role.' else 'This candidate has already been submitted for this role.' end;
      insert into public.partner_submissions (partner_id, agency_id, mandate_id, full_name, email, phone, resume_file_url, current_location, total_experience_years, current_employer, current_job_title, note, email_key, phone_key, outcome, match_kind, matched_candidate_id)
      values (me, v_agency, p_mandate_id, v_name, btrim(p_email), nullif(btrim(coalesce(p_phone, '')), ''), p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, p_note, ek, pk, 'duplicate_rejected',
              case when linked.added_by = me then 'same_partner_same_role' else 'same_role_other_partner' end, matched)
      returning submission_code into v_code;
      return jsonb_build_object('result', 'duplicate', 'code', v_code, 'message', dup_msg);
    end if;

    -- This partner brought the person first (another role): no review needed, just add them to the new role.
    if exists (select 1 from public.partner_submissions where partner_id = me and outcome in ('accepted', 'approved') and candidate_id = matched) then
      insert into public.candidate_mandate_links (candidate_id, mandate_id, stage, added_by)
      select matched, p_mandate_id, 'sourced', me
       where not exists (select 1 from public.candidate_mandate_links where candidate_id = matched and mandate_id = p_mandate_id);
      insert into public.partner_submissions (partner_id, agency_id, mandate_id, full_name, email, phone, resume_file_url, current_location, total_experience_years, current_employer, current_job_title, note, email_key, phone_key, outcome, match_kind, matched_candidate_id, candidate_id)
      values (me, v_agency, p_mandate_id, v_name, btrim(p_email), nullif(btrim(coalesce(p_phone, '')), ''), p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, p_note, ek, pk, 'accepted', 'own_earlier_submission', matched, matched)
      returning submission_code into v_code;
      return jsonb_build_object('result', 'accepted', 'code', v_code, 'candidate_id', matched, 'message', 'Submitted.');
    end if;

    -- Everyone else: the admin decides. Nothing is created or linked, and no ownership moves.
    v_kind := case when exists (
        select 1 from public.partner_submissions s
         where s.outcome in ('accepted', 'approved', 'needs_review') and s.partner_id <> me
           and (s.candidate_id = matched or s.email_key = ek or (pk is not null and s.phone_key = pk))
      ) then 'other_partner_other_role' else 'in_database' end;
    v_snap := jsonb_build_object(
      'candidate', (select jsonb_build_object('id', c.id, 'name', c.full_name, 'email', c.email, 'added', c.created_at, 'source', c.created_by) from public.candidates c where c.id = matched),
      'links', (select coalesce(jsonb_agg(jsonb_build_object('mandate_id', l.mandate_id, 'role', mm.role_title, 'client', mm.client_name, 'stage', l.stage, 'at', l.created_at) order by l.created_at), '[]'::jsonb)
                  from public.candidate_mandate_links l join public.mandates mm on mm.id = l.mandate_id where l.candidate_id = matched),
      'partner_history', (select coalesce(jsonb_agg(jsonb_build_object('code', s.submission_code, 'partner', coalesce(pp.full_name, 'a partner'), 'role', mm.role_title, 'outcome', s.outcome, 'at', s.created_at) order by s.created_at), '[]'::jsonb)
                  from public.partner_submissions s left join public.profiles pp on pp.id = s.partner_id left join public.mandates mm on mm.id = s.mandate_id
                 where s.candidate_id = matched or s.email_key = ek or (pk is not null and s.phone_key = pk))
    );
    insert into public.partner_submissions (partner_id, agency_id, mandate_id, full_name, email, phone, resume_file_url, current_location, total_experience_years, current_employer, current_job_title, note, email_key, phone_key, outcome, match_kind, matched_candidate_id, match_snapshot)
    values (me, v_agency, p_mandate_id, v_name, btrim(p_email), nullif(btrim(coalesce(p_phone, '')), ''), p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, p_note, ek, pk, 'needs_review', v_kind, matched, v_snap)
    returning submission_code into v_code;
    insert into public.notifications (user_id, type, title, body, link)
    select a.id, 'partner_submission_review', 'Partner submission to check: ' || v_name, v_title, '/partners' from public.profiles a where a.role = 'admin';
    return jsonb_build_object('result', 'review', 'code', v_code, 'message', 'Received. We will check this candidate against our records and update you.');
  end if;

  -- 3. A new person: create them and add them to the role.
  insert into public.candidates (full_name, email, phone, resume_file_url, current_location, total_experience_years, current_employer, current_job_title, status, created_by, created_by_user, recruiter_seed_note)
  values (v_name, btrim(p_email), nullif(btrim(coalesce(p_phone, '')), ''), p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, 'awaiting_input', 'vendor_submitted', me, p_note)
  returning id into v_cand;
  insert into public.candidate_mandate_links (candidate_id, mandate_id, stage, added_by) values (v_cand, p_mandate_id, 'sourced', me);
  insert into public.partner_submissions (partner_id, agency_id, mandate_id, full_name, email, phone, resume_file_url, current_location, total_experience_years, current_employer, current_job_title, note, email_key, phone_key, outcome, candidate_id)
  values (me, v_agency, p_mandate_id, v_name, btrim(p_email), nullif(btrim(coalesce(p_phone, '')), ''), p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, p_note, ek, pk, 'accepted', v_cand)
  returning submission_code into v_code;
  return jsonb_build_object('result', 'accepted', 'code', v_code, 'candidate_id', v_cand, 'message', 'Submitted.');
end $f$;

-- The old name still works for pages that are open in a browser: same checks, same rules.
create or replace function public.vendor_submit_candidate(p_mandate_id uuid, p_full_name text, p_email text, p_phone text default null::text, p_resume_file_url text default null::text, p_current_location text default null::text, p_total_experience_years numeric default null::numeric, p_current_employer text default null::text, p_current_job_title text default null::text, p_note text default null::text)
returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare r jsonb;
begin
  r := public.partner_submit_candidate(p_mandate_id, p_full_name, p_email, p_phone, p_resume_file_url, p_current_location, p_total_experience_years, p_current_employer, p_current_job_title, p_note);
  if r->>'result' = 'duplicate' then raise exception '%', r->>'message'; end if;
  return nullif(r->>'candidate_id', '')::uuid;
end $f$;

-- What a partner sees about their own attempts that did not become a candidate on the role (the rest show in My Submissions).
create or replace function public.partner_my_attempts()
returns table(id uuid, code text, candidate_name text, mandate_id uuid, role_title text, status text, note text, created_at timestamptz)
language sql stable security definer set search_path to 'public' as $f$
  select s.id, s.submission_code, s.full_name, s.mandate_id, public.public_text(m.role_title, m.client_name, m.private_terms),
         case s.outcome when 'needs_review' then 'Under review' when 'duplicate_rejected' then 'Already submitted' else 'Not taken forward' end,
         case when s.outcome = 'declined' then s.decision_note end, s.created_at
    from public.partner_submissions s join public.mandates m on m.id = s.mandate_id
   where coalesce(public.current_user_role(), '') = 'freelancer' and s.partner_id = auth.uid() and s.outcome in ('needs_review', 'duplicate_rejected', 'declined')
   order by s.created_at desc limit 200;
$f$;

-- Admin: the review queue and the full record of attempts.
create or replace function public.admin_list_partner_submissions(p_outcome text default null, p_limit integer default 200)
returns table(id uuid, code text, partner_name text, agency_name text, mandate_id uuid, role_title text, client_name text, full_name text, email text, phone text, outcome text,
              match_kind text, matched_candidate_id uuid, match_snapshot jsonb, decided_at timestamptz, decision_note text, created_at timestamptz)
language sql stable security definer set search_path to 'public' as $f$
  select s.id, s.submission_code, p.full_name, a.name, s.mandate_id, m.role_title, m.client_name, s.full_name, s.email, s.phone, s.outcome,
         s.match_kind, s.matched_candidate_id, s.match_snapshot, s.decided_at, s.decision_note, s.created_at
    from public.partner_submissions s
    left join public.profiles p on p.id = s.partner_id
    left join public.vendor_agencies a on a.id = s.agency_id
    left join public.mandates m on m.id = s.mandate_id
   where coalesce(public.current_user_role(), '') = 'admin' and (p_outcome is null or s.outcome = p_outcome)
   order by s.created_at desc limit greatest(1, least(coalesce(p_limit, 200), 500));
$f$;

create or replace function public.admin_decide_partner_submission(p_id uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $f$
declare s record;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only admins can decide this.'; end if;
  select * into s from public.partner_submissions where id = p_id for update;
  if s.id is null then raise exception 'Submission not found.'; end if;
  if s.outcome <> 'needs_review' then raise exception 'This was already decided.'; end if;
  if p_approve then
    -- Approving credits this partner for this role. It adds the existing person to the role; it never moves who they belong to.
    if s.matched_candidate_id is not null and not exists (select 1 from public.candidate_mandate_links where candidate_id = s.matched_candidate_id and mandate_id = s.mandate_id) then
      insert into public.candidate_mandate_links (candidate_id, mandate_id, stage, added_by) values (s.matched_candidate_id, s.mandate_id, 'sourced', s.partner_id);
    end if;
    update public.partner_submissions set outcome = 'approved', candidate_id = s.matched_candidate_id, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_id;
  else
    update public.partner_submissions set outcome = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_id;
  end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (s.partner_id, 'partner_submission_decision',
          case when p_approve then s.full_name || ' was accepted' else s.full_name || ' was not taken forward' end, nullif(btrim(coalesce(p_note, '')), ''), '/vendor/submissions');
end $f$;

revoke all on function public.norm_email(text) from public, anon;
revoke all on function public.norm_phone(text) from public, anon;
revoke all on function public.partner_submit_candidate(uuid, text, text, text, text, text, numeric, text, text, text) from public, anon;
revoke all on function public.partner_my_attempts() from public, anon;
revoke all on function public.admin_list_partner_submissions(text, integer) from public, anon;
revoke all on function public.admin_decide_partner_submission(uuid, boolean, text) from public, anon;
grant execute on function public.norm_email(text) to authenticated, service_role;
grant execute on function public.norm_phone(text) to authenticated, service_role;
grant execute on function public.partner_submit_candidate(uuid, text, text, text, text, text, numeric, text, text, text) to authenticated;
grant execute on function public.partner_my_attempts() to authenticated;
grant execute on function public.admin_list_partner_submissions(text, integer) to authenticated;
grant execute on function public.admin_decide_partner_submission(uuid, boolean, text) to authenticated;
