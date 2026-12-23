-- Miles Traveled: database schema for Supabase.
-- Run this once in Supabase → SQL Editor, then run seed.sql.
-- Everyone whose email is on a row in "people" can sign in. "Who sees and changes what" below says what they get.

create table if not exists people (
  id text primary key default substr(md5(random()::text), 1, 10),
  name text not null unique,
  kind text not null default 'person',          -- 'family' (has a profile + login), 'person', or 'group'
  email text,                                   -- family members sign in with this
  photo text,                                   -- storage path of their face
  color text,
  birthday date,
  notes text,
  members text[] default '{}',                  -- for a group: people.id of everyone in it
  started date,                                 -- for a family group: the wedding day; before it the group doesn't exist yet
  side text default '1',                        -- side of the family: '1', '2' or 'both'
  talked date,                                  -- the last time they were interviewed about their trips
  admin boolean default false,                  -- admins invite people and choose their side
  created_at timestamptz default now()
);

create table if not exists homes (
  id text primary key default substr(md5(random()::text), 1, 10),
  person_id text references people(id) on delete cascade,
  from_date date not null,
  place text not null
);

create table if not exists countries (
  country text primary key,
  continent text
);

create table if not exists places (
  place text primary key,
  city text, state text,
  country text references countries(country) on update cascade,
  latlong text,
  kind text default 'town',                     -- town, or a spot inside one (a church, a friend's house)
  parent text references places(place) on update cascade on delete set null   -- a spot's town
);

create table if not exists airports (
  code text primary key,
  name text,
  place text,                                   -- its town; joins places the first time you fly there
  latlong text
);

create table if not exists trips (
  id text primary key default substr(md5(random()::text), 1, 10),
  name text not null,
  place text references places(place) on update cascade,
  start_date date, end_date date,
  date_confidence text default 'Exact',
  trip_type text, status text default 'Done',
  organization text, notes text, map_group text,
  other_cost numeric, photo text,
  people text[] default '{}',                   -- who went (rows below only list people when they differ)
  groups text[] default '{}',                   -- group labels, like WR Team
  skip text[] default '{}',                     -- interview questions nobody can answer: story, door, type, when, photo
  created_at timestamptz default now()
);

create table if not exists legs (
  id text primary key default substr(md5(random()::text), 1, 10),
  trip_id text references trips(id) on delete set null,
  mode text not null default 'Flight',
  date date, end_date date,
  from_text text, from_place text references places(place) on update cascade,
  to_text text, to_place text references places(place) on update cascade,
  from_airport text, to_airport text,
  miles numeric,
  miles_source text,                            -- typed (yours), estimate (straight line), road (from the road route)
  seq int,                                      -- order among legs on the same day (set with the arrows)
  people text[] default '{}',                   -- people.id of everyone on this leg
  date_confidence text, notes text, photo text, name text, map_group text,
  class text, cost numeric, flight_no text,
  door_hours numeric,                           -- on a travel day's first leg: door-to-door hours someone remembers
  created_at timestamptz default now()
);

create table if not exists stays (
  id text primary key default substr(md5(random()::text), 1, 10),
  trip_id text references trips(id) on delete set null,
  place text not null references places(place) on update cascade,
  arrive date not null,
  leave date not null,                           -- the morning you left (not a night)
  people text[] default '{}',
  confidence text,                              -- how sure: Exact, Estimated, Rough guess
  in_transit boolean default false,             -- a layover night: never left the airport
  notes text, cost numeric,
  created_at timestamptz default now(),
  check (leave > arrive)
);

-- Mountains climbed (Climbed), on a planned trip (Planned), or on the someday list (Want to climb).
-- Colorado 14ers are built into the app; any other mountain keeps its own height and map spot here.
create table if not exists summits (
  id text primary key default substr(md5(random()::text), 1, 10),
  peak text not null,
  elevation_ft numeric, latlong text, range text,
  date date,
  status text default 'Climbed',
  trip_id text references trips(id) on delete set null,
  people text[] default '{}',
  notes text,
  created_at timestamptz default now()
);

create table if not exists stories (
  id text primary key default substr(md5(random()::text), 1, 10),
  date date, title text, body text,
  trip_id text references trips(id) on delete set null,
  leg_id text references legs(id) on delete set null,
  stay_id text references stays(id) on delete set null,
  place text references places(place) on update cascade,
  people text[] default '{}',
  tags text,
  author text references people(id) on delete set null,
  created_at timestamptz default now()
);

create table if not exists photos (
  id text primary key default substr(md5(random()::text), 1, 10),
  path text not null,                            -- storage path in the "photos" bucket
  caption text, date date,
  trip_id text references trips(id) on delete set null,
  leg_id text references legs(id) on delete set null,
  stay_id text references stays(id) on delete set null,
  story_id text references stories(id) on delete set null,
  place text references places(place) on update cascade,
  people text[] default '{}',
  taken_at text,                                 -- camera time, local wall clock (YYYY-MM-DDTHH:MM)
  latlong text,                                  -- where the camera was, from the photo file
  created_at timestamptz default now()
);

create table if not exists clips (
  id text primary key default substr(md5(random()::text), 1, 10),
  trip_id text references trips(id) on delete set null,
  person_id text references people(id) on delete set null,  -- who's talking
  path text not null,                            -- storage path in the "photos" bucket, under voice/
  seconds numeric, note text,
  created_at timestamptz default now()
);

create table if not exists documents (
  id text primary key default substr(md5(random()::text), 1, 10),
  person_id text references people(id) on delete cascade,
  type text, name text, country text, expires date, notes text
);

create table if not exists wishes (
  id text primary key default substr(md5(random()::text), 1, 10),
  person_id text references people(id) on delete cascade,
  country text references countries(country) on update cascade,
  status text default 'Want to go'
);

create table if not exists packing (
  id text primary key default substr(md5(random()::text), 1, 10),
  trip_type text default 'Any', item text not null, category text
);

create table if not exists packing_checks (
  id text primary key default substr(md5(random()::text), 1, 10),
  trip_id text references trips(id) on delete cascade,
  item_id text references packing(id) on delete cascade
);

create table if not exists layers (
  id text primary key default substr(md5(random()::text), 1, 10),
  name text not null,
  geojson jsonb not null,                        -- Google Earth folders, simplified
  created_at timestamptz default now()
);

create table if not exists pins (
  id text primary key default substr(md5(random()::text), 1, 10),
  layer_id text references layers(id) on delete cascade,
  name text, folder text, subfolder text, latlong text, notes text,
  place text references places(place) on update cascade on delete set null,
  trip_id text references trips(id) on delete set null
);

-- Road routes for drives, fetched once from a free router by the app and kept here so they aren't
-- fetched again. key = rounded "lat,lng;lat,lng" of the two ends; geom = encoded polyline, null = no road route.
create table if not exists routes (
  key text primary key,
  geom text,
  created_at timestamptz default now()
);

-- Each data update records its number here, so the app can say which update to run next.
create table if not exists app_settings (key text primary key, value text);
insert into app_settings (key, value) values ('schema_version', '30') on conflict do nothing;

-- ---------------------------------------------------------------- access
-- Only people listed with an email can read or write anything.
create or replace function is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where admin and lower(email) = lower(auth.jwt() ->> 'email'));
$$;

-- Who sees and changes what (update 69).
--   Seeing:   admins and anyone marked "both sides" see everything. Everyone else sees their own side of the family:
--             the people on it, and every trip that someone on their side (or on both sides) was on.
--   Changing: admins change everything. Everyone else changes only their own household: its people and homes, and
--             trips that someone in the household was on. Deleting a whole trip needs everyone on it to be household.
--   A household is the smallest family group someone is in, the same way the app groups faces under "View as".
-- These look things up on behalf of whoever is signed in, and only ever answer about that person.
create or replace function my_person() returns people
language sql stable security definer set search_path = public as $$
  select p from people p where lower(p.email) = lower(auth.jwt() ->> 'email') limit 1;
$$;

create or replace function sees_all() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(m.admin, false) or m.side = 'both' from my_person() m), false);
$$;

-- everyone in my household, me included
create or replace function my_household() returns text[]
language sql stable security definer set search_path = public as $$
  with me as (select id from my_person() where id is not null),
  groups as (
    select g.id, g.name, array_agg(p.id) as fam from people g join people p on p.id = any(g.members) and p.kind = 'family'
    where g.kind = 'group' and (g.started is null or g.started <= current_date) group by g.id, g.name having count(*) >= 2),
  smallest as (
    select distinct on (m.id) m.id as person, g.id as grp from people m join groups g on m.id = any(g.fam)
    where m.kind = 'family' order by m.id, cardinality(g.fam), g.name)
  select coalesce(array_agg(distinct x), '{}') from (
    select id as x from me
    union select s.person from smallest s where s.grp = (select grp from smallest where person = (select id from me))) y;
$$;

-- people whose trips I see
create or replace function my_side() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}') from people p, my_person() m
  where m.id is not null and p.kind <> 'group' and ((select sees_all()) or coalesce(p.side, '1') in (coalesce(m.side, '1'), 'both') or p.id = any((select my_household())::text[]));
$$;

create or replace function my_trips() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(t.id), '{}') from trips t where t.people && (select my_side())::text[];
$$;

create or replace function my_edit_trips() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(t.id), '{}') from trips t where t.people && (select my_household())::text[];
$$;

-- names I need: my side, plus whoever was along on a trip I see, plus groups any of them are in
create or replace function my_people() returns text[]
language sql stable security definer set search_path = public as $$
  with t as (select unnest(my_trips()) as id),
  who as (
    select unnest(my_side()) as p
    union select unnest(x.people || coalesce(x.groups, '{}')) from trips x join t using (id)
    union select unnest(l.people) from legs l join t on t.id = l.trip_id
    union select unnest(s.people) from stays s join t on t.id = s.trip_id
    union select unnest(m.people) from summits m join t on t.id = m.trip_id
    union select unnest(h.people) from photos h join t on t.id = h.trip_id
    union select unnest(o.people || o.author) from stories o join t on t.id = o.trip_id)
  select coalesce(array_agg(distinct p.id), '{}') from people p
  where p.id in (select w.p from who w) or (p.kind = 'group' and p.members && (select my_side())::text[]);
$$;

do $$ declare f text; begin
  foreach f in array array['my_person','sees_all','my_household','my_side','my_trips','my_edit_trips','my_people'] loop
    execute format('revoke all on function %I() from public, anon', f);
    execute format('grant execute on function %I() to authenticated', f);
  end loop;
end $$;

-- Every table: "see" says which rows you can read, "edit" which you can add, change and delete.
-- The (select ...) around each lookup makes the database work it out once per request, not once per row.
do $$ declare t text; begin
  foreach t in array array['people','homes','countries','places','airports','trips','legs','stays','summits','stories','photos',
    'documents','wishes','packing','packing_checks','layers','pins','app_settings','routes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists family_all on %I', t);
    execute format('drop policy if exists see on %I', t);
    execute format('drop policy if exists edit on %I', t);
    execute format('drop policy if exists add_new on %I', t);
    execute format('drop policy if exists change on %I', t);
    execute format('drop policy if exists take_out on %I', t);
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using ((select is_admin())) with check ((select is_admin()))', t);
  end loop;
  -- shared lists: everyone reads them and can add to them (a new town, a new road), only admins change what's there
  foreach t in array array['countries','places','airports','routes','packing','app_settings'] loop
    execute format('create policy see on %I for select to authenticated using ((select is_member()))', t);
  end loop;
  foreach t in array array['places','airports','routes'] loop
    execute format('create policy add_new on %I for insert to authenticated with check ((select is_member()))', t);
  end loop;
  -- what belongs to a trip goes with the trip
  foreach t in array array['legs','stays','summits','stories','photos'] loop
    execute format('create policy see on %I for select to authenticated using ((select sees_all()) or trip_id = any((select my_trips())::text[]) or (trip_id is null and people && (select my_side())::text[]))', t);
    execute format('create policy edit on %I for all to authenticated using (trip_id = any((select my_edit_trips())::text[]) or (trip_id is null and people && (select my_household())::text[]))
      with check (trip_id = any((select my_edit_trips())::text[]) or (trip_id is null and people && (select my_household())::text[]))', t);
  end loop;
end $$;

create policy see on trips for select to authenticated using ((select sees_all()) or people && (select my_side())::text[]);
create policy add_new on trips for insert to authenticated with check (people && (select my_household())::text[]);
create policy change on trips for update to authenticated using (people && (select my_household())::text[]) with check (people && (select my_household())::text[]);
create policy take_out on trips for delete to authenticated using (people <> '{}' and people <@ (select my_household())::text[]);

-- people: anyone can add a travel companion; family, groups, emails and sides are for admins (guard_people below)
create policy see on people for select to authenticated
  using ((select sees_all()) or id = any((select my_people())::text[]) or (kind = 'person' and side = (select m.side from my_person() m)));
create policy add_new on people for insert to authenticated with check (id = any((select my_household())::text[]) or (kind = 'person' and (select is_member())));
create policy change on people for update to authenticated using (id = any((select my_household())::text[])) with check (id = any((select my_household())::text[]));

create policy see on homes for select to authenticated using ((select sees_all()) or person_id = any((select my_side())::text[]));
create policy edit on homes for all to authenticated using (person_id = any((select my_household())::text[])) with check (person_id = any((select my_household())::text[]));
create policy see on wishes for select to authenticated using ((select sees_all()) or person_id = any((select my_side())::text[]));
create policy edit on wishes for all to authenticated using (person_id = any((select my_household())::text[])) with check (person_id = any((select my_household())::text[]));
create policy edit on documents for all to authenticated using (person_id = any((select my_household())::text[])) with check (person_id = any((select my_household())::text[]));
create policy edit on packing_checks for all to authenticated using (trip_id = any((select my_edit_trips())::text[])) with check (trip_id = any((select my_edit_trips())::text[]));

-- Voice clips go with their trip, like photos do (update 70).
alter table clips enable row level security;
drop policy if exists admin_all on clips;
drop policy if exists see on clips;
drop policy if exists edit on clips;
create policy admin_all on clips for all to authenticated using ((select is_admin())) with check ((select is_admin()));
create policy see on clips for select to authenticated using ((select sees_all()) or trip_id = any((select my_trips())::text[]) or (trip_id is null and person_id = any((select my_side())::text[])));
create policy edit on clips for all to authenticated
  using (trip_id = any((select my_edit_trips())::text[]) or (trip_id is null and person_id = any((select my_household())::text[])))
  with check (trip_id = any((select my_edit_trips())::text[]) or (trip_id is null and person_id = any((select my_household())::text[])));

-- Only admins can change a sign-in email, an admin mark or a side of the family, or delete a person (update 63).
create or replace function guard_people() returns trigger
language plpgsql set search_path = public as $$
begin
  -- only people signed in through the app are checked
  if current_user not in ('authenticated', 'anon') or is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Only an admin can delete a person.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    -- the app saves with "add or update"; when the person already exists, the update check below decides
    if new.id = any(my_people()) then return new; end if;
    if coalesce(new.admin, false) or nullif(new.email, '') is not null or new.side = 'both' or new.kind <> 'person' then
      raise exception 'Only an admin can add family or a group, or invite someone.' using errcode = '42501';
    end if;
    new.side := (select case when m.side = '2' then '2' else '1' end from my_person() m);   -- a companion belongs to the side of whoever adds them
    return new;
  end if;
  if new.id is distinct from old.id
     or new.kind is distinct from old.kind
     or new.members is distinct from old.members
     or coalesce(new.admin, false) is distinct from coalesce(old.admin, false)
     or nullif(new.email, '') is distinct from nullif(old.email, '')
     or new.side is distinct from old.side then
    raise exception 'Only an admin can change a sign-in email, an admin, a group or a side of the family.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_people on people;
create trigger guard_people before insert or update or delete on people
  for each row execute function guard_people();

-- Private bucket for photos and faces.
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
-- Photo files: you can open a file when you can see the photo (or the face) it belongs to, or you added it yourself.
drop policy if exists family_photos on storage.objects;
drop policy if exists photos_see on storage.objects;
drop policy if exists photos_add on storage.objects;
drop policy if exists photos_change on storage.objects;
drop policy if exists photos_remove on storage.objects;
create policy photos_see on storage.objects for select to authenticated using (bucket_id = 'photos' and (
  (select sees_all()) or ((select is_member()) and owner_id = (select auth.uid())::text)
  or name in (select p.path from public.photos p) or name in (select f.photo from public.people f where f.photo is not null)
  or name in (select c.path from public.clips c)));
create policy photos_add on storage.objects for insert to authenticated with check (bucket_id = 'photos' and (select is_member()));
create policy photos_change on storage.objects for update to authenticated
  using (bucket_id = 'photos' and ((select is_admin()) or ((select is_member()) and owner_id = (select auth.uid())::text)))
  with check (bucket_id = 'photos' and ((select is_admin()) or ((select is_member()) and owner_id = (select auth.uid())::text)));
create policy photos_remove on storage.objects for delete to authenticated using (bucket_id = 'photos' and (
  (select is_admin()) or ((select is_member()) and (owner_id = (select auth.uid())::text
  or name in (select p.path from public.photos p where p.trip_id = any((select my_edit_trips())::text[]))
  or name in (select c.path from public.clips c where c.trip_id = any((select my_edit_trips())::text[]))))));
