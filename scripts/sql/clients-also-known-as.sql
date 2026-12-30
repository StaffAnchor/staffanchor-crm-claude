-- Other names a client goes by (comma separated). Keeps the client's own employees out of role matches.
alter table public.clients add column if not exists also_known_as text;
