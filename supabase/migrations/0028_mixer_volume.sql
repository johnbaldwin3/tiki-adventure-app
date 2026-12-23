-- Mixers (juices, sodas, cream of coconut, milk, cream) are counted as one
-- running total instead of an open bottle with sealed spares: buying a big
-- carton or a 24-pack of cans just adds its volume.
--
--  * remaining_ml is everything we have of a mixer, so it can go past the
--    old 5000 ml limit. Its size_ml is null: size_ml is the most an open
--    bottle can hold, and still limits every other bottle
--    (cabinet_items_remaining_within_size). record_pour and undo_pour
--    already work with a null size.
--  * pack_ml is the size a mixer was last bought in (for the next "Bought it").
--
-- Mixers already on a shelf keep all they have: the spares' volume is added
-- to the open bottle's. Safe to run before the app update, and to run twice.

alter table public.cabinet_items
  add column if not exists pack_ml numeric(6, 1) check (pack_ml is null or (pack_ml >= 10 and pack_ml <= 5000));

comment on column public.cabinet_items.pack_ml is 'Mixers only: container size last bought, in ml. Their remaining_ml is the total across all containers, and size_ml is null.';

alter table public.cabinet_items drop constraint if exists cabinet_items_remaining_ml_check;
alter table public.cabinet_items add constraint cabinet_items_remaining_ml_check
  check (remaining_ml is null or (remaining_ml >= 0 and remaining_ml <= 99999));

with mixers as (
  select c.household_id, c.ingredient_id,
    (select sum(coalesce(c.spare_sizes[i], c.size_ml, 0)) from generate_series(1, c.spares) as i) as sealed
  from public.cabinet_items c
  where c.ingredient_id in (
      'pineapple-juice', 'coconut-water', 'passion-fruit-puree', 'white-peach-puree',
      'cranberry-juice', 'tomato-juice', 'sugar-cane-juice',
      'ginger-ale', 'ginger-beer', 'cola', 'grapefruit-soda', 'coffee',
      'cream-of-coconut', 'milk', 'cream')
    and (c.size_ml is not null or c.spares > 0)
)
update public.cabinet_items c
set pack_ml = coalesce(c.pack_ml, c.size_ml),
    remaining_ml = case
      when c.remaining_ml is null then nullif(m.sealed, 0)
      else least(99999, c.remaining_ml + coalesce(m.sealed, 0))
    end,
    size_ml = null,
    spares = 0,
    spare_sizes = '{}'
from mixers m
where c.household_id = m.household_id and c.ingredient_id = m.ingredient_id;

-- New Supabase projects don't grant table access by default: be explicit
-- (the column is covered by the table grants; repeated here for staging).
grant select, insert, update, delete on public.cabinet_items to authenticated;
