-- Member originals: a drink someone made up themselves, shared with every
-- member and credited to them.
--
-- Our own recipes (source = 'ours', migration 0008) stay private to the
-- household that added them and its friends (0018), because most are
-- copied from books and web pages. An original is the creator's own work,
-- so it's theirs to share:
--
--  * cocktails.is_original: only on our own recipes. Every member can read
--    an original (still members only: no anon reads, as since 0018).
--  * Credit is cocktails.added_by; the app shows the creator's name from
--    member_directory() (0021), so no extra name lookup is exposed here.
--  * Only the creator's household can edit an original, or mark/unmark a
--    recipe as one. Other members can read, rate and shop for it. A
--    friend can still edit a non-original recipe they can see, as before.
--  * Delete is unchanged: only the taster who added it.

alter table public.cocktails
  add column is_original boolean not null default false;

alter table public.cocktails add constraint cocktails_original_is_ours
  check (not is_original or source = 'ours');

create index cocktails_is_original_idx on public.cocktails (is_original) where is_original;

comment on column public.cocktails.is_original is 'A member''s own creation (source=ours): readable by every member and credited to added_by. Only the creator''s household can edit it.';

-- Read: the catalog, your household's and friends' recipes, and every original.
drop policy "Catalog for members, own recipes for household and friends" on public.cocktails;
create policy "Catalog for members, own recipes for household and friends, originals for all" on public.cocktails for select to authenticated
  using (
    (select public.current_taster_id()) is not null
    and (source <> 'ours' or is_original or added_by in (select public.visible_taster_ids()))
  );

-- Add: as before (your own recipe, credited to you); it may be an original.
-- (The insert policy from 0008 already pins added_by to the current taster.)

-- Edit: our recipes as before, except an original (before or after the
-- change) belongs to the creator's household.
drop policy "Tasters can edit our recipes" on public.cocktails;
create policy "Tasters can edit our recipes; originals only by the creator's household" on public.cocktails for update to authenticated
  using (
    source = 'ours'
    and (select public.current_taster_id()) is not null
    and (
      not is_original
      or added_by in (select t.id from public.tasters t where t.household_id = (select public.current_household_id()))
    )
  )
  with check (
    source = 'ours'
    and (select public.current_taster_id()) is not null
    and (
      not is_original
      or added_by in (select t.id from public.tasters t where t.household_id = (select public.current_household_id()))
    )
  );

-- Column grants: the new column can be set on add and edit (the policies
-- above decide whose), never by anon.
grant insert (is_original) on public.cocktails to authenticated;
grant update (is_original) on public.cocktails to authenticated;
grant select (is_original) on public.cocktails to authenticated, service_role;
grant insert (is_original), update (is_original) on public.cocktails to service_role;
