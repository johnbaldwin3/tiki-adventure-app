-- Spare bottles: sealed bottles of the same thing waiting behind the open one.
--
-- We still track one open bottle per style (its size and how much is
-- left). `spares` counts the unopened backups. When the open bottle runs
-- low the app reminds us a spare is waiting (and keeps it off the shopping
-- list); "Open the next bottle" takes one off the count and resets the
-- level to full. Existing rows start with no spares.

alter table public.cabinet_items
  add column if not exists spares smallint not null default 0 check (spares between 0 and 99);

comment on column public.cabinet_items.spares is 'Sealed spare bottles of this style behind the open one (0-99).';

-- New Supabase projects don't grant table access by default: be explicit
-- (the column is covered by the table grants; repeated here for staging).
grant select, insert, update, delete on public.cabinet_items to authenticated;
