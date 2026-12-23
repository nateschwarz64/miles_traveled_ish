-- Miles Traveled: database schema for Supabase.
-- Run this once in Supabase → SQL Editor, then run seed.sql.
-- Everyone whose email is on a row in "people" can sign in and see/edit the family's data.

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

alter table people enable row level security;
drop policy if exists family_all on people;
create policy family_all on people for all to authenticated using (is_member()) with check (is_member());
alter table homes enable row level security;
drop policy if exists family_all on homes;
create policy family_all on homes for all to authenticated using (is_member()) with check (is_member());
alter table countries enable row level security;
drop policy if exists family_all on countries;
create policy family_all on countries for all to authenticated using (is_member()) with check (is_member());
alter table places enable row level security;
drop policy if exists family_all on places;
create policy family_all on places for all to authenticated using (is_member()) with check (is_member());
alter table airports enable row level security;
drop policy if exists family_all on airports;
create policy family_all on airports for all to authenticated using (is_member()) with check (is_member());
alter table trips enable row level security;
drop policy if exists family_all on trips;
create policy family_all on trips for all to authenticated using (is_member()) with check (is_member());
alter table legs enable row level security;
drop policy if exists family_all on legs;
create policy family_all on legs for all to authenticated using (is_member()) with check (is_member());
alter table stays enable row level security;
drop policy if exists family_all on stays;
create policy family_all on stays for all to authenticated using (is_member()) with check (is_member());
alter table stories enable row level security;
drop policy if exists family_all on stories;
create policy family_all on stories for all to authenticated using (is_member()) with check (is_member());
alter table photos enable row level security;
drop policy if exists family_all on photos;
create policy family_all on photos for all to authenticated using (is_member()) with check (is_member());
alter table documents enable row level security;
drop policy if exists family_all on documents;
create policy family_all on documents for all to authenticated using (is_member()) with check (is_member());
alter table wishes enable row level security;
drop policy if exists family_all on wishes;
create policy family_all on wishes for all to authenticated using (is_member()) with check (is_member());
alter table packing enable row level security;
drop policy if exists family_all on packing;
create policy family_all on packing for all to authenticated using (is_member()) with check (is_member());
alter table packing_checks enable row level security;
drop policy if exists family_all on packing_checks;
create policy family_all on packing_checks for all to authenticated using (is_member()) with check (is_member());
alter table layers enable row level security;
drop policy if exists family_all on layers;
create policy family_all on layers for all to authenticated using (is_member()) with check (is_member());
alter table pins enable row level security;
drop policy if exists family_all on pins;
create policy family_all on pins for all to authenticated using (is_member()) with check (is_member());
alter table summits enable row level security;
drop policy if exists family_all on summits;
create policy family_all on summits for all to authenticated using (is_member()) with check (is_member());
alter table app_settings enable row level security;
drop policy if exists family_all on app_settings;
create policy family_all on app_settings for all to authenticated using (is_member()) with check (is_member());
alter table routes enable row level security;
drop policy if exists family_all on routes;
create policy family_all on routes for all to authenticated using (is_member()) with check (is_member());

-- Only admins can change a sign-in email, an admin mark or a side of the family, or delete a person (update 63).
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where admin and lower(email) = lower(auth.jwt() ->> 'email'));
$$;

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
    if exists (select 1 from people where id = new.id) then return new; end if;
    if coalesce(new.admin, false) or nullif(new.email, '') is not null or new.side = 'both' then
      raise exception 'Only an admin can invite someone or let them see both sides.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id
     or coalesce(new.admin, false) is distinct from coalesce(old.admin, false)
     or nullif(new.email, '') is distinct from nullif(old.email, '')
     or new.side is distinct from old.side then
    raise exception 'Only an admin can change a sign-in email, an admin or a side of the family.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists guard_people on people;
create trigger guard_people before insert or update or delete on people
  for each row execute function guard_people();

-- Private bucket for photos and faces.
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
drop policy if exists family_photos on storage.objects;
create policy family_photos on storage.objects for all to authenticated
  using (bucket_id = 'photos' and is_member()) with check (bucket_id = 'photos' and is_member());
