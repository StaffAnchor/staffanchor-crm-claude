-- Job posts, JDs and the website never name the client.
alter table public.mandates add column if not exists share_kit jsonb, add column if not exists private_terms text[];

create or replace function public.public_text(p_text text, p_name text, p_terms text[])
returns text language plpgsql immutable set search_path to 'public' as $f$
declare
  t text; n text := btrim(coalesce(p_name, '')); prev text; terms text[] := coalesce(p_terms, '{}'); out text := p_text;
begin
  if out is null then return null; end if;
  -- A sentence that carries a link, email or phone number is dropped whole.
  out := regexp_replace(out, '[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+', E'\x01', 'g');
  out := regexp_replace(out, '(https?://|www\.)\S*[^[:space:].,;)]', E'\x01', 'gi');
  out := regexp_replace(out, '(\+91[ -]?)?[6-9][0-9]{4}[ -]?[0-9]{5}', E'\x01', 'g');
  out := regexp_replace(out, E'[^.!?\n]*\x01[^.!?\n]*[.!?]?', '', 'g');
  if n <> '' and n !~* 'staffanchor' then
    terms := terms || n;
    n := btrim(regexp_replace(regexp_replace(n, '\((i|india)\)', ' ', 'gi'), '\s+', ' ', 'g'));
    loop
      terms := terms || n;
      prev := n;
      n := btrim(regexp_replace(n, '[[:space:],]+(india|pvt\.?|private|ltd\.?|limited|llp|llc|inc\.?|technologies|technology|solutions)\.?$', '', 'i'));
      exit when n = prev;
    end loop;
    terms := terms || n || regexp_replace(n, '\.(com|in|io|ai|co)$', '', 'i');
  end if;
  for t in select x from unnest(terms) x where length(btrim(x)) >= 3 order by length(btrim(x)) desc loop
    out := regexp_replace(out, '(^|[^A-Za-z0-9])' || regexp_replace(btrim(t), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '(?![A-Za-z0-9])', '\1the company', 'gi');
  end loop;
  return regexp_replace(out, '(^|[.!?]\s+)the company', '\1The company', 'g');
end $f$;

create or replace function public.get_open_job_listing(p_mandate_id uuid)
returns table(id uuid, role_title text, category text, sub_domain text, sub_domains text[], city text, cities text[], budget_min numeric, budget_max numeric, experience_min integer, experience_max integer, client_display text, job_description text, jd_overview text, jd_responsibilities text, jd_candidate_profile text, jd_compensation_benefits text, created_at timestamp with time zone, work_mode text, sales_cycle text, deal_size_band text, deal_size_currency text, selling_style text, listing_kind text, short_code text)
language sql stable security definer set search_path to 'public' as $f$
  select
    m.id, public_text(m.role_title, m.client_name, m.private_terms), m.category, m.sub_domain, m.sub_domains, m.city, m.cities,
    case when m.show_pay_on_listing then m.budget_min end, case when m.show_pay_on_listing then m.budget_max end,
    m.experience_min, case when m.experience_max >= coalesce(m.experience_min, 0) then m.experience_max end,
    -- The client is never named on a public listing.
    case when coalesce(btrim(m.public_client_label), '') <> '' and public_text(m.public_client_label, m.client_name, m.private_terms) = m.public_client_label
         then m.public_client_label else 'A confidential client' end,
    public_text(m.job_description, m.client_name, m.private_terms), public_text(m.jd_overview, m.client_name, m.private_terms),
    public_text(m.jd_responsibilities, m.client_name, m.private_terms), public_text(m.jd_candidate_profile, m.client_name, m.private_terms),
    public_text(m.jd_compensation_benefits, m.client_name, m.private_terms),
    m.created_at,
    m.work_mode, m.sales_cycle, m.deal_size_band, m.deal_size_currency, m.selling_style, m.listing_kind, m.short_code
  from public.mandates m
  where m.id = p_mandate_id and m.status = 'open';
$f$;

create or replace function public.get_open_job_listings()
returns table(id uuid, role_title text, category text, sub_domain text, sub_domains text[], city text, cities text[], budget_min numeric, budget_max numeric, experience_min integer, experience_max integer, client_display text, job_description text, jd_overview text, jd_responsibilities text, jd_candidate_profile text, jd_compensation_benefits text, created_at timestamp with time zone, work_mode text, sales_cycle text, deal_size_band text, deal_size_currency text, selling_style text, listing_kind text, short_code text)
language sql stable security definer set search_path to 'public' as $f$
  select
    m.id, public_text(m.role_title, m.client_name, m.private_terms), m.category, m.sub_domain, m.sub_domains, m.city, m.cities,
    case when m.show_pay_on_listing then m.budget_min end, case when m.show_pay_on_listing then m.budget_max end,
    m.experience_min, case when m.experience_max >= coalesce(m.experience_min, 0) then m.experience_max end,
    -- The client is never named on a public listing.
    case when coalesce(btrim(m.public_client_label), '') <> '' and public_text(m.public_client_label, m.client_name, m.private_terms) = m.public_client_label
         then m.public_client_label else 'A confidential client' end,
    public_text(m.job_description, m.client_name, m.private_terms), public_text(m.jd_overview, m.client_name, m.private_terms),
    public_text(m.jd_responsibilities, m.client_name, m.private_terms), public_text(m.jd_candidate_profile, m.client_name, m.private_terms),
    public_text(m.jd_compensation_benefits, m.client_name, m.private_terms),
    m.created_at,
    m.work_mode, m.sales_cycle, m.deal_size_band, m.deal_size_currency, m.selling_style, m.listing_kind, m.short_code
  from public.mandates m
  where m.status = 'open'
  order by m.created_at desc;
$f$;

create or replace function public.keep_client_name_hidden() returns trigger language plpgsql set search_path to 'public' as $f$
begin
  new.show_client_name := false;
  return new;
end $f$;
drop trigger if exists keep_client_name_hidden on public.mandates;
create trigger keep_client_name_hidden before insert or update of show_client_name on public.mandates
  for each row execute function public.keep_client_name_hidden();

update public.mandates set show_client_name = false where show_client_name is distinct from false;
