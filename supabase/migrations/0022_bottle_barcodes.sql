-- Bottle barcodes: quicker ways to add a bottle to our bar.
--
-- When a member saves a bottle they scanned, its barcode (UPC/EAN, stored
-- as 13 digits, or 8 for EAN-8) is remembered with the bottle's name,
-- catalog style and size. The next scan of that bottle -- by anyone in
-- Equal Parts -- fills in at once, without asking an outside database.
-- The saved names also feed the "as you type" bottle suggestions.
--
--  * Shared by every member (a bottle is the same bottle in every bar).
--    Any member can read them, add one, or correct one; signed-out
--    visitors see nothing.
--  * updated_by must be the member writing (no writing as someone else).
--  * Nothing personal: no household, no levels.

create table public.bottle_barcodes (
  barcode text primary key check (barcode ~ '^([0-9]{8}|[0-9]{13})$'),
  product text not null check (char_length(product) <= 120 and btrim(product) <> ''),
  ingredient_id text not null check (
    char_length(ingredient_id) <= 64 and ingredient_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  size_ml integer check (size_ml is null or size_ml between 10 and 5000),
  updated_by uuid references public.tasters(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bottle_barcodes is 'Barcodes of bottles members have saved to their bar (name, catalog style, size), so the next scan fills in at once. Shared by all members.';

create index bottle_barcodes_updated_at_idx on public.bottle_barcodes (updated_at desc);

alter table public.bottle_barcodes enable row level security;

create policy "Members can read bottle barcodes" on public.bottle_barcodes for select to authenticated
  using ((select public.current_taster_id()) is not null);
create policy "Members can add bottle barcodes" on public.bottle_barcodes for insert to authenticated
  with check (updated_by = (select public.current_taster_id()));
create policy "Members can correct bottle barcodes" on public.bottle_barcodes for update to authenticated
  using ((select public.current_taster_id()) is not null)
  with check (updated_by = (select public.current_taster_id()));

-- New Supabase projects don't grant table access by default: be explicit.
revoke all on public.bottle_barcodes from anon, public;
grant select, insert, update on public.bottle_barcodes to authenticated;
grant all on public.bottle_barcodes to service_role;
