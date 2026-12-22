-- Spare bottles remember their own size.
--
-- `spares` (0024) only counts the sealed bottles behind the open one, so a
-- 1 L bought behind a 750 ml counted as another 750 ml. `spare_sizes`
-- holds each spare's size in ml, next one to open first. The app reads a
-- missing (or null) entry as "same size as the open bottle", so existing
-- rows need no backfill. Safe to run before the app update.

alter table public.cabinet_items
  add column if not exists spare_sizes integer[] not null default '{}'
    check (cardinality(spare_sizes) <= 99);

comment on column public.cabinet_items.spare_sizes is 'Size in ml of each sealed spare, next to open first (missing or null = same as the open bottle).';

-- New Supabase projects don't grant table access by default: be explicit
-- (the column is covered by the table grants; repeated here for staging).
grant select, insert, update, delete on public.cabinet_items to authenticated;
