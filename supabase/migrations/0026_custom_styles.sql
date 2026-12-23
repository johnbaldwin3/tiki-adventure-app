-- Bottle styles members make themselves, for a bottle nothing in the
-- catalog (src/data/ingredients.ts) fits -- e.g. a ginger liqueur before
-- the catalog had one. Made from the add-a-bottle and edit-bottle forms.
--
--  * Shared by everyone in Equal Parts, like the catalog: any member can
--    read them all and add one; nobody edits or deletes them from the app.
--  * id is "custom-" + the name as a slug, so it never clashes with a
--    catalog id; cabinet_items.ingredient_id (format-checked, not a foreign
--    key) stores it like any other style. One name per style (case-insensitive).
--  * family is one of the catalog's groups (src/data/families.ts).
-- Explicit grants: newer Supabase projects (staging) don't grant by default.

begin;

create table public.custom_styles (
  id text primary key check (char_length(id) <= 64 and id ~ '^custom-[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 2 and 60 and name = btrim(name)),
  family text not null check (family in (
    'Rum', 'Other cane spirits', 'Gin & genever', 'Whiskey', 'Brandy', 'Agave', 'Vodka', 'Liqueurs',
    'Amari, aperitivi & absinthe', 'Wine, sherry & port', 'Syrups', 'Bitters', 'Juices & purées', 'Mixers', 'Other'
  )),
  created_by uuid references public.tasters(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index custom_styles_name_key on public.custom_styles (lower(name));

comment on table public.custom_styles is 'Bottle styles members added when nothing in the catalog fit. Shared by all members; ids start "custom-".';

alter table public.custom_styles enable row level security;

revoke all on public.custom_styles from anon, authenticated;
grant select on public.custom_styles to authenticated;
grant insert (id, name, family, created_by) on public.custom_styles to authenticated;
grant all on public.custom_styles to service_role;

create policy "Members can read custom styles" on public.custom_styles
  for select to authenticated
  using ((select public.current_taster_id()) is not null);

create policy "Members can add custom styles" on public.custom_styles
  for insert to authenticated
  with check (created_by = (select public.current_taster_id()));

commit;
