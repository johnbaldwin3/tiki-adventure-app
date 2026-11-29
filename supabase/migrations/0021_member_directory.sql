-- The family: every member can see who else is in the app.
--
-- Tasters stay private (0018: you only read your household and friends,
-- and only their ratings). This adds one read-only list for the Members
-- page: each member's name, initials, which household (shared bar) they
-- belong to, whether they're an admin, when they joined, and how they
-- relate to you. No emails, no ratings, no bars.
--
--  * relation: 'me' | 'household' (shares your bar) | 'friend' (you see
--    each other's ratings) | 'member' (everyone else).
--  * Only people who have signed in at least once: a claimed invite that
--    was never used isn't a member yet.
--  * Empty for signed-out visitors and accounts not linked to a taster.

create function public.member_directory()
returns table (
  id uuid,
  initials text,
  display_name text,
  household_id uuid,
  household_name text,
  is_admin boolean,
  joined_at timestamptz,
  relation text
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select public.current_taster_id() as id, public.current_household_id() as household_id
  ),
  visible as (
    select v as id from public.visible_taster_ids() v
  )
  select
    t.id,
    t.initials,
    t.display_name,
    t.household_id,
    h.name,
    t.is_admin,
    t.created_at,
    case
      when t.id = me.id then 'me'
      when t.household_id = me.household_id then 'household'
      when t.id in (select id from visible) then 'friend'
      else 'member'
    end
  from public.tasters t
  join public.households h on h.id = t.household_id
  cross join me
  where me.id is not null
    and (t.id = me.id or public.taster_has_signed_in(t.id))
  order by h.name, t.display_name
$$;

comment on function public.member_directory() is 'Every member (signed in at least once) for the Members page: name, initials, household, admin flag, joined date and relation to the viewer. No ratings or emails. Empty when signed out.';

revoke execute on function public.member_directory() from public, anon, authenticated;
grant execute on function public.member_directory() to authenticated, service_role;
