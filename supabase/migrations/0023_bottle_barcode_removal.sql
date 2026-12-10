-- Bottle barcodes, part 2: members can take a wrong barcode off.
--
-- A barcode can now be added to (or changed on) any bottle in our bar from
-- its edit page, and typed or scanned when adding a bottle by name or
-- photo. A barcode that was typed wrong, or that now belongs to a
-- different bottle, needs to come off, so members can delete rows too.
-- The table stays shared by every member (a bottle is the same bottle in
-- every bar); signed-out visitors still see and change nothing.

create policy "Members can remove bottle barcodes" on public.bottle_barcodes for delete to authenticated
  using ((select public.current_taster_id()) is not null);

-- New Supabase projects don't grant table access by default: be explicit.
grant delete on public.bottle_barcodes to authenticated;

-- A bottle's own barcodes are looked up by style (its edit page).
create index if not exists bottle_barcodes_ingredient_idx on public.bottle_barcodes (ingredient_id);
