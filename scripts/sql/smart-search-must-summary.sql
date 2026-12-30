-- Smart search keeps how many people show each number of the mandatory requirements, so the page can say
-- "6 have both of your requirements, 19 have one" even though only the best few are stored.
alter table public.mandate_smart_searches add column if not exists must_summary jsonb;
