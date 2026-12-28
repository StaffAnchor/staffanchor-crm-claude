-- The full brief behind each role on the public partner page: a practical "at a glance" window (who to look for, deal, team, hours)
-- and the complete JD. Public to every visitor, so it never names the client: every free-text field goes through public_text(), and
-- the pay section of the JD appears only when the role's "show pay on listing" switch is on. Commission and guarantee are NOT in here.
-- Service role only, same visibility rules as get_public_partner_roles.

create or replace function public.get_public_partner_briefs()
returns table(mandate_id uuid, brief jsonb)
language sql stable security definer set search_path to 'public' as $f$
  select m.id,
    jsonb_strip_nulls(jsonb_build_object(
      'level', nullif(btrim(m.seniority_band), ''),
      'work_mode', nullif(btrim(m.work_mode), ''),
      'working_days', nullif(btrim(m.working_days), ''),
      'shift', nullif(btrim(m.shift_timing), ''),
      'week_off', nullif(btrim(m.week_off_type), ''),
      'reports_to', nullif(btrim(public.public_text(m.reporting_manager_title, m.client_name, m.private_terms)), ''),
      'team_handling', nullif(btrim(m.team_handling), ''),
      'team_size', nullif(btrim(m.team_size_band), ''),
      'headcount', m.headcount,
      'sales_cycle', nullif(btrim(m.sales_cycle), ''),
      'deal_currency', nullif(btrim(m.deal_size_currency), ''),
      'deal_size', nullif(btrim(m.deal_size_band), ''),
      'company_size', nullif(btrim(m.company_size_band), ''),
      'urgent', coalesce(m.is_urgent, false),
      'own_device', coalesce(m.requires_own_device, false),
      'languages', to_jsonb(coalesce(m.languages_required, array[]::text[])),
      'sells_to', to_jsonb(coalesce(m.industries_sold_to, array[]::text[])),
      'preferred_industries', to_jsonb(coalesce(m.preferred_industries, array[]::text[])),
      'selling_style', nullif(btrim(public.public_text(m.selling_style, m.client_name, m.private_terms)), ''),
      'customer_profile', nullif(btrim(public.public_text(m.customer_profile, m.client_name, m.private_terms)), ''),
      'must_haves', (select coalesce(jsonb_agg(public.public_text(x, m.client_name, m.private_terms)), '[]'::jsonb) from unnest(coalesce(m.must_haves, array[]::text[])) x where btrim(x) <> ''),
      'good_to_haves', (select coalesce(jsonb_agg(public.public_text(x, m.client_name, m.private_terms)), '[]'::jsonb) from unnest(coalesce(m.good_to_haves, array[]::text[])) x where btrim(x) <> ''),
      'first_3_months', nullif(btrim(public.public_text(m.expectation_3_month, m.client_name, m.private_terms)), ''),
      'first_6_months', nullif(btrim(public.public_text(m.expectation_6_month, m.client_name, m.private_terms)), ''),
      'first_year', nullif(btrim(public.public_text(m.expectation_1_year, m.client_name, m.private_terms)), ''),
      'jd_overview', nullif(btrim(public.public_text(coalesce(nullif(btrim(m.jd_overview), ''), m.job_description), m.client_name, m.private_terms)), ''),
      'jd_responsibilities', nullif(btrim(public.public_text(m.jd_responsibilities, m.client_name, m.private_terms)), ''),
      'jd_profile', nullif(btrim(public.public_text(m.jd_candidate_profile, m.client_name, m.private_terms)), ''),
      'jd_pay', case when coalesce(m.show_pay_on_listing, false) then nullif(btrim(public.public_text(m.jd_compensation_benefits, m.client_name, m.private_terms)), '') end
    ))
  from public.mandates m
  where m.partner_visibility = 'all'
    and m.status = 'open'
    and coalesce(m.is_archived, false) = false
    and (m.partner_apply_deadline is null or m.partner_apply_deadline >= current_date);
$f$;

revoke all on function public.get_public_partner_briefs() from public, anon, authenticated;
grant execute on function public.get_public_partner_briefs() to service_role;
