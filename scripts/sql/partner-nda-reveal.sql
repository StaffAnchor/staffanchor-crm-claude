-- Partner NDAs and the client-name reveal. A partner sees a client's name for a role only after: approved on the role,
-- agreement accepted, every required NDA signed, and an admin clicks Reveal. All of it is logged.
insert into storage.buckets (id, name, public) values ('partner-ndas', 'partner-ndas', false) on conflict (id) do nothing;

create table if not exists public.partner_ndas (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('general', 'client')),
  client_id uuid references public.clients(id),
  title text not null,
  file_path text not null,
  file_sha256 text not null,
  active boolean not null default true,
  uploaded_by uuid,
  created_at timestamptz not null default now(),
  check ((kind = 'general' and client_id is null) or (kind = 'client' and client_id is not null))
);
create unique index if not exists partner_ndas_one_general on public.partner_ndas ((1)) where kind = 'general' and active;
create unique index if not exists partner_ndas_one_per_client on public.partner_ndas (client_id) where kind = 'client' and active;
alter table public.partner_ndas enable row level security;

create table if not exists public.partner_nda_signatures (
  id uuid primary key default gen_random_uuid(),
  nda_id uuid not null references public.partner_ndas(id),
  agency_id uuid not null,
  partner_id uuid not null,
  signer_name text not null,
  signature text not null,
  file_sha256 text not null,
  signed_ip text,
  signed_at timestamptz not null default now(),
  unique (nda_id, agency_id)
);
alter table public.partner_nda_signatures enable row level security;

create table if not exists public.partner_client_reveals (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null,
  partner_id uuid not null,
  status text not null check (status in ('awaiting_nda', 'revealed', 'hidden')),
  requested_by uuid,
  requested_at timestamptz not null default now(),
  revealed_at timestamptz,
  hidden_at timestamptz,
  unique (mandate_id, partner_id)
);
alter table public.partner_client_reveals enable row level security;

create table if not exists public.partner_client_reveal_log (
  id bigint generated always as identity primary key,
  mandate_id uuid not null,
  partner_id uuid not null,
  actor uuid,
  action text not null,
  note text,
  at timestamptz not null default now()
);
alter table public.partner_client_reveal_log enable row level security;

create or replace function public.partner_nda_records_guard() returns trigger language plpgsql as $f$
begin raise exception 'Signed NDAs and the reveal history cannot be changed.'; end $f$;
drop trigger if exists partner_nda_signatures_guard on public.partner_nda_signatures;
create trigger partner_nda_signatures_guard before update or delete on public.partner_nda_signatures for each row execute function public.partner_nda_records_guard();
drop trigger if exists partner_client_reveal_log_guard on public.partner_client_reveal_log;
create trigger partner_client_reveal_log_guard before update or delete on public.partner_client_reveal_log for each row execute function public.partner_nda_records_guard();

-- The NDAs a partner must have signed before a role's client can be shown: the general one, and the client's own if there is one.
create or replace function public.partner_required_ndas(p_mandate_id uuid) returns setof uuid
language sql stable security definer set search_path to 'public' as $f$
  select n.id from public.partner_ndas n
   where n.active and (n.kind = 'general' or n.client_id = (select client_id from public.mandates where id = p_mandate_id));
$f$;

create or replace function public.partner_client_label(p_mandate_id uuid, p_show boolean, p_name text, p_label text) returns text
language sql stable security definer set search_path to 'public' as $f$
  select case
    when p_show then p_name
    when exists (
      select 1 from public.partner_client_reveals r
        join public.mandate_assignments ma on ma.mandate_id = r.mandate_id and ma.freelancer_id = r.partner_id
       where r.mandate_id = p_mandate_id and r.partner_id = auth.uid() and r.status = 'revealed'
    ) then p_name
    else coalesce(p_label, 'Confidential client')
  end
$f$;

do $r$
declare f record; d text; nd text;
begin
  for f in select oid, proname from pg_proc where pronamespace = 'public'::regnamespace and proname in ('get_my_vendor_mandates', 'get_my_vendor_candidates', 'get_my_vendor_submissions') loop
    d := pg_get_functiondef(f.oid);
    nd := replace(d, 'case when m.show_client_name then m.client_name else coalesce(m.public_client_label, ''Confidential client'') end', 'public.partner_client_label(m.id, m.show_client_name, m.client_name, m.public_client_label)');
    if nd = d then raise exception 'Client label not found in %', f.proname; end if;
    execute nd;
  end loop;
end $r$;

create or replace function public.admin_upsert_partner_nda(p_kind text, p_client_id uuid, p_title text, p_file_path text, p_sha text) returns uuid
language plpgsql security definer set search_path to 'public' as $f$
declare v_id uuid;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can upload an NDA.'; end if;
  if p_kind not in ('general', 'client') then raise exception 'Choose general or client NDA.'; end if;
  if p_kind = 'client' and p_client_id is null then raise exception 'Choose the client this NDA is for.'; end if;
  if nullif(btrim(coalesce(p_title, '')), '') is null then raise exception 'Give the NDA a title.'; end if;
  update public.partner_ndas set active = false
   where active and kind = p_kind and (p_kind = 'general' or client_id = p_client_id);
  insert into public.partner_ndas (kind, client_id, title, file_path, file_sha256, uploaded_by)
  values (p_kind, case when p_kind = 'client' then p_client_id end, btrim(p_title), p_file_path, p_sha, auth.uid()) returning id into v_id;
  return v_id;
end $f$;

create or replace function public.admin_nda_overview()
returns table(id uuid, kind text, client_id uuid, client_name text, title text, active boolean, created_at timestamptz, signed_count bigint)
language sql stable security definer set search_path to 'public' as $f$
  select n.id, n.kind, n.client_id, c.name, n.title, n.active, n.created_at,
         (select count(*) from public.partner_nda_signatures s where s.nda_id = n.id)
    from public.partner_ndas n left join public.clients c on c.id = n.client_id
   where coalesce(public.current_user_role(), '') = 'admin'
   order by n.active desc, n.created_at desc;
$f$;

create or replace function public.admin_reveal_overview()
returns table(mandate_id uuid, role_title text, client_name text, partner_id uuid, partner_name text, agency_name text, agreement_ok boolean,
              ndas_needed integer, ndas_signed integer, reveal_status text)
language sql stable security definer set search_path to 'public' as $f$
  select m.id, m.role_title, m.client_name, ma.freelancer_id, coalesce(p.full_name, p.email), va.name,
         exists (select 1 from public.partner_agreements ag where ag.agency_id = p.vendor_agency_id and ag.status = 'accepted'),
         (select count(*)::int from public.partner_required_ndas(m.id)),
         (select count(*)::int from public.partner_required_ndas(m.id) rn
            where exists (select 1 from public.partner_nda_signatures s where s.nda_id = rn and s.agency_id = p.vendor_agency_id)),
         coalesce(r.status, 'none')
    from public.mandate_assignments ma
    join public.mandates m on m.id = ma.mandate_id and m.status in ('open', 'on_hold')
    join public.profiles p on p.id = ma.freelancer_id and p.role = 'freelancer'
    left join public.vendor_agencies va on va.id = p.vendor_agency_id
    left join public.partner_client_reveals r on r.mandate_id = ma.mandate_id and r.partner_id = ma.freelancer_id
   where coalesce(public.current_user_role(), '') = 'admin'
   order by m.role_title, partner_name;
$f$;

create or replace function public.admin_reveal_client(p_mandate_id uuid, p_partner_id uuid) returns text
language plpgsql security definer set search_path to 'public' as $f$
declare v_agency uuid; v_needed int; v_signed int; v_status text; v_title text; v_existing text;
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can reveal a client name.'; end if;
  if not exists (select 1 from public.mandate_assignments where mandate_id = p_mandate_id and freelancer_id = p_partner_id) then
    raise exception 'This partner is not approved on this role.';
  end if;
  select vendor_agency_id into v_agency from public.profiles where id = p_partner_id;
  if v_agency is null or not exists (select 1 from public.partner_agreements where agency_id = v_agency and status = 'accepted') then
    raise exception 'The partner has not accepted the agreement yet.';
  end if;
  select count(*)::int into v_needed from public.partner_required_ndas(p_mandate_id);
  if v_needed = 0 then raise exception 'Upload an NDA first (a general one, or one for this client). A client name is never shown without an NDA.'; end if;
  select count(*)::int into v_signed from public.partner_required_ndas(p_mandate_id) rn
   where exists (select 1 from public.partner_nda_signatures s where s.nda_id = rn and s.agency_id = v_agency);
  select status into v_existing from public.partner_client_reveals where mandate_id = p_mandate_id and partner_id = p_partner_id;
  if v_existing in ('revealed', 'awaiting_nda') then raise exception 'This is already in progress or done.'; end if;
  v_status := case when v_signed = v_needed then 'revealed' else 'awaiting_nda' end;
  insert into public.partner_client_reveals (mandate_id, partner_id, status, requested_by, revealed_at)
  values (p_mandate_id, p_partner_id, v_status, auth.uid(), case when v_status = 'revealed' then now() end)
  on conflict (mandate_id, partner_id) do update set status = excluded.status, requested_by = excluded.requested_by, requested_at = now(),
    revealed_at = excluded.revealed_at, hidden_at = null;
  insert into public.partner_client_reveal_log (mandate_id, partner_id, actor, action, note) values (p_mandate_id, p_partner_id, auth.uid(), 'reveal_' || v_status, null);
  select public.public_text(role_title, client_name, private_terms) into v_title from public.mandates where id = p_mandate_id;
  insert into public.notifications (user_id, type, title, body, link)
  values (p_partner_id, 'partner_reveal',
          case when v_status = 'revealed' then 'You can now see the client for ' || v_title else 'Sign the NDA to see the client for ' || v_title end,
          case when v_status = 'revealed' then null else 'The client name is shown once the NDA is signed.' end,
          case when v_status = 'revealed' then '/vendor/mandates' else '/vendor/nda' end);
  return v_status;
end $f$;

create or replace function public.admin_hide_client(p_mandate_id uuid, p_partner_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $f$
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then raise exception 'Only an admin can hide a client name.'; end if;
  update public.partner_client_reveals set status = 'hidden', hidden_at = now() where mandate_id = p_mandate_id and partner_id = p_partner_id and status <> 'hidden';
  if not found then raise exception 'Nothing to hide.'; end if;
  insert into public.partner_client_reveal_log (mandate_id, partner_id, actor, action, note) values (p_mandate_id, p_partner_id, auth.uid(), 'hide', nullif(btrim(coalesce(p_note, '')), ''));
end $f$;

-- What a partner can read and sign: the general NDA, plus a client's NDA once an admin has started the reveal for one of their roles.
create or replace function public.partner_my_ndas()
returns table(id uuid, kind text, title text, role_title text, signed boolean, signed_at timestamptz, signed_name text)
language sql stable security definer set search_path to 'public' as $f$
  with me as (select id, vendor_agency_id from public.profiles where id = auth.uid() and role = 'freelancer'),
  visible as (
    select n.id, n.kind, n.title, null::text as role_title from public.partner_ndas n where n.active and n.kind = 'general'
    union
    select distinct on (n.id) n.id, n.kind, n.title, public.public_text(m.role_title, m.client_name, m.private_terms)
      from public.partner_client_reveals r
      join public.mandates m on m.id = r.mandate_id
      join public.partner_ndas n on n.kind = 'client' and n.client_id = m.client_id and n.active
     where r.partner_id = auth.uid() and r.status in ('awaiting_nda', 'revealed')
  )
  select v.id, v.kind, v.title, v.role_title, s.id is not null, s.signed_at, s.signer_name
    from visible v cross join me
    left join public.partner_nda_signatures s on s.nda_id = v.id and s.agency_id = me.vendor_agency_id
   order by (s.id is not null), v.kind;
$f$;

create or replace function public.partner_can_read_nda(p_nda_id uuid) returns boolean
language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from public.partner_my_ndas() x where x.id = p_nda_id)
      or exists (select 1 from public.partner_nda_signatures s join public.profiles p on p.vendor_agency_id = s.agency_id where s.nda_id = p_nda_id and p.id = auth.uid());
$f$;

create or replace function public.partner_sign_nda(p_nda_id uuid, p_name text, p_signature text, p_ip text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_agency uuid; v_sha text; v_title text; v_opened int := 0; r record; v_needed int; v_signed int;
begin
  select vendor_agency_id into v_agency from public.profiles where id = auth.uid() and role = 'freelancer';
  if v_agency is null then raise exception 'Only a partner can sign an NDA.'; end if;
  if not exists (select 1 from public.partner_my_ndas() x where x.id = p_nda_id) then raise exception 'This NDA is not available to you.'; end if;
  if exists (select 1 from public.partner_nda_signatures where nda_id = p_nda_id and agency_id = v_agency) then raise exception 'You have already signed this NDA.'; end if;
  if length(btrim(coalesce(p_name, ''))) < 3 then raise exception 'Type your full name to sign.'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or length(p_signature) < 400 or length(p_signature) > 150000 then
    raise exception 'Draw your signature in the box.';
  end if;
  select file_sha256, title into v_sha, v_title from public.partner_ndas where id = p_nda_id and active;
  if v_sha is null then raise exception 'This NDA is no longer current. Refresh the page.'; end if;
  insert into public.partner_nda_signatures (nda_id, agency_id, partner_id, signer_name, signature, file_sha256, signed_ip)
  values (p_nda_id, v_agency, auth.uid(), btrim(p_name), p_signature, v_sha, left(p_ip, 64));
  for r in select mandate_id from public.partner_client_reveals where partner_id = auth.uid() and status = 'awaiting_nda' loop
    select count(*)::int into v_needed from public.partner_required_ndas(r.mandate_id);
    select count(*)::int into v_signed from public.partner_required_ndas(r.mandate_id) rn
     where exists (select 1 from public.partner_nda_signatures s where s.nda_id = rn and s.agency_id = v_agency);
    if v_needed > 0 and v_needed = v_signed then
      update public.partner_client_reveals set status = 'revealed', revealed_at = now() where mandate_id = r.mandate_id and partner_id = auth.uid();
      insert into public.partner_client_reveal_log (mandate_id, partner_id, actor, action, note) values (r.mandate_id, auth.uid(), auth.uid(), 'revealed_after_nda', v_title);
      v_opened := v_opened + 1;
    end if;
  end loop;
  insert into public.notifications (user_id, type, title, body, link)
  select p.id, 'partner_nda_signed', btrim(p_name) || ' signed an NDA', v_title, '/partners?view=clients' from public.profiles p where p.role = 'admin';
  return jsonb_build_object('signed', true, 'clients_now_visible', v_opened);
end $f$;

create or replace function public.get_nda_signature(p_nda_id uuid, p_agency_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare j jsonb;
begin
  if coalesce(public.current_user_role(), '') <> 'admin'
     and not exists (select 1 from public.profiles where id = auth.uid() and role = 'freelancer' and vendor_agency_id = p_agency_id) then
    return null;
  end if;
  select jsonb_build_object('title', n.title, 'kind', n.kind, 'signer_name', s.signer_name, 'signature', s.signature, 'signed_at', s.signed_at,
                            'ip', s.signed_ip, 'sha256', s.file_sha256, 'agency', va.name)
    into j
    from public.partner_nda_signatures s join public.partner_ndas n on n.id = s.nda_id left join public.vendor_agencies va on va.id = s.agency_id
   where s.nda_id = p_nda_id and s.agency_id = p_agency_id;
  return j;
end $f$;

revoke all on function public.partner_required_ndas(uuid) from public, anon, authenticated;
revoke all on function public.partner_client_label(uuid, boolean, text, text) from public, anon;
revoke all on function public.admin_upsert_partner_nda(text, uuid, text, text, text) from public, anon;
revoke all on function public.admin_nda_overview() from public, anon;
revoke all on function public.admin_reveal_overview() from public, anon;
revoke all on function public.admin_reveal_client(uuid, uuid) from public, anon;
revoke all on function public.admin_hide_client(uuid, uuid, text) from public, anon;
revoke all on function public.partner_my_ndas() from public, anon;
revoke all on function public.partner_can_read_nda(uuid) from public, anon;
revoke all on function public.partner_sign_nda(uuid, text, text, text) from public, anon;
revoke all on function public.get_nda_signature(uuid, uuid) from public, anon;
grant execute on function public.partner_client_label(uuid, boolean, text, text) to authenticated;
grant execute on function public.admin_upsert_partner_nda(text, uuid, text, text, text) to authenticated;
grant execute on function public.admin_nda_overview() to authenticated;
grant execute on function public.admin_reveal_overview() to authenticated;
grant execute on function public.admin_reveal_client(uuid, uuid) to authenticated;
grant execute on function public.admin_hide_client(uuid, uuid, text) to authenticated;
grant execute on function public.partner_my_ndas() to authenticated;
grant execute on function public.partner_can_read_nda(uuid) to authenticated;
grant execute on function public.partner_sign_nda(uuid, text, text, text) to authenticated;
grant execute on function public.get_nda_signature(uuid, uuid) to authenticated;
