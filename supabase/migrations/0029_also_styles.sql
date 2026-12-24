-- A bottle can count as more than one style.
--
-- Each cabinet row has one main style (ingredient_id). `also_styles` lists
-- other styles the same bottle can stand in for -- e.g. an aged rum that
-- also does when a recipe calls for a light gold rum -- so those drinks
-- count as makeable and "We made this" pours from this bottle. Ids are
-- checked by the app (catalog or custom style, not the main one).
-- Existing rows need no backfill. Run before the app update.
-- (0028 is set aside for the mixers change; the order they run in doesn't matter.)

begin;

alter table public.cabinet_items
  add column if not exists also_styles text[] not null default '{}'
    check (cardinality(also_styles) <= 8);

comment on column public.cabinet_items.also_styles is 'Other styles this bottle can stand in for in recipes (style ids; the main one is ingredient_id).';

-- New Supabase projects don't grant table access by default: be explicit
-- (the column is covered by the table grants; repeated here for staging).
grant select, insert, update, delete on public.cabinet_items to authenticated;

commit;
