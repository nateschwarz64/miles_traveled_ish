# Miles Traveled: the web app

A travel app for you and your family. You can log trips, write stories, tag the people you went with and add their faces. It also has maps, charts, a route replay, a yearly Wrapped, and a nerdy stats corner. It's built from your cleaned travel sheet and your Google Earth file.

- **web/**: the app itself. It's plain files with no build step.
- **supabase/**: the database setup, plus all your data ready to load.
- **tools/export_seed.py**: rebuilds the data files from `Travel Clean.xlsx` and a Google Earth `.kml` if you ever need to.

It runs on two free services:
- **Supabase** holds the data and photos and handles sign-in.
- **Netlify** (or Vercel, or GitHub Pages) hosts the page.

## Set it up (about 15 minutes, once)

### 1. Make the database
1. Go to [supabase.com](https://supabase.com) and create a free account and a new project. Pick any name, and a region near you.
2. Open **SQL Editor → New query**. Paste in all of `supabase/schema.sql` and click **Run**.
3. Start a new query with all of `supabase/seed.sql` and run it. This loads your 74 trips, 364 flights and drives, 138 stays, 125 places and the people you traveled with.
4. Open **Project Settings → API Keys**. Copy the **Project URL** and the **publishable** key (sb_publishable_…).

The seed files hold personal travel data, so they are kept out of this repository. Generate them with `tools/export_seed.py`.

### 2. Point the app at it
`web/config.js` holds the project URL and publishable key:

```js
window.TRAVEL_CONFIG = {
  supabaseUrl: 'https://abcdefgh.supabase.co',
  supabaseAnonKey: 'sb_publishable_...',
};
```

The publishable key is safe to put on a public site. The database only answers emails that are listed in the people table.

### Optional: let Claude read stories
In **＋ → Tell a trip** you can type numbered stops for free. To paste plain sentences instead, deploy `supabase/functions/read-story` as an Edge Function (keep "Verify JWT" on) and save a Claude API key as the secret `ANTHROPIC_API_KEY`. The key stays in Supabase and never reaches the browser.

### 3. Put it online
The app is hosted on **GitHub Pages** at https://nateschwarz64.github.io/miles_traveled_ish/. The workflow in `.github/workflows/pages.yml` publishes the `web` folder every time `main` changes, with no build step. To set it up once: in the repo go to **Settings → Pages** and set **Source** to **GitHub Actions**.

Any static host works too (Netlify, Vercel): point it at the `web` folder, with no build command. All paths in the app are relative, so it runs from a subfolder like `/miles_traveled_ish/`.

### 4. Allow sign-in from that link
In Supabase, go to **Authentication → URL Configuration**. Set **Site URL** to your new link, and add it under **Redirect URLs** too.

### 5. Open it on your phone
1. Open the link and type your email. You'll get a sign-in link by email; open it on the same phone.
2. Add the app to your home screen:
   - iPhone: Share → Add to Home Screen.
   - Android: menu → Install app.

## Adding your family
1. Open **☰ Menu → People and groups**, tap **+ Person** (or **Edit** on someone), and set "This is" to **Family**.
2. Pick their side of the family and enter their email. They can sign in with it from then on.
3. Put them in a group with the people they live with, like "Ann's family". That group is their household.
4. Tap **📷 Add photo** to give anyone a face. Faces show up in the people race, on trips, on stories and in Wrapped.

Who can do what (the database enforces this, see "Who sees and changes what" in `supabase/schema.sql`):

| | Sees | Changes |
|---|---|---|
| Admins | Everything | Everything |
| Family marked "Both sides" | Everything | Their household's people, homes and trips |
| Other family | Their side: its people, and trips someone on that side (or on both sides) was on | Their household's people, homes and trips |
| Anyone else who signs in | Nothing | Nothing |

A household's trips are the ones somebody in it was on. Deleting a whole trip needs everyone on it to be from the household. Places, groups, emails and backups are for admins. On a new install, mark yourself first: `update people set admin = true where email = 'you@example.com';`

## What's in it

**Home**
- A departure-board odometer of lifetime miles, with a spinning globe and a plane lapping it.
- An "I'm here" button that logs tonight from your location.
- Upcoming trips with a countdown.
- On this day, next milestones and badges.

**Map**
- Where you slept, sized by nights.
- Flights as great-circle arcs and drives as lines.
- Countries shaded by nights, US states, and your bucket list in gold.
- **Names along the bottom** to turn people on and off. One name shows that person's trips, more show the trips they were all on, and *Everyone's trips* gives each person their own color. Replay plays the same people.
- **Replay**, which draws every flight and drive in order with a running mile counter at 1×, 4× or 16×.

**Trips**
- Search and filters.
- Each trip has its own map, people, stories, photos, flights, drives, stays, costs and a packing list.
- **+ New trip** adds the flights, drives and stays in one go.
- The flight form can scan a boarding pass and works out the miles itself.
- The ⇄ button makes the return flight.

**Stories**
- Postcard-style stories with a map stamp, people's faces, polaroid photos and tags.
- A story can hang on a trip, a flight or drive, a stay or a place.
- Stories show up on each person's page and in Wrapped.
- **Voice clips**: record someone telling a trip (**＋ Add → Voice** on a trip, or **Record while they talk** in Tell a trip), or add a voice memo. Recording keeps going while you use the rest of the app. Clips play on the trip, on the person's page and over the trip's replay. They're kept with the photos, under `voice/`, at about 20 MB an hour.

**People**
- An animated race of the people you travel with, by miles, trips or legs, faces climbing year by year.
- A family leaderboard, a race between family members, and "who's been where".
- Each person's page shows miles together, first and last trip together, countries, a chart of miles together over time, stories and photos.

**Stats**
- Miles over time, with dashed lines for each lap of the Earth.
- Countries collected over time.
- A passport page with a stamp for each country.
- A grid of where you slept every night of a year.
- **Nerd corner**:
  - Hours in the air and time zones crossed.
  - Your miles at light speed.
  - Farthest point from home, and how close that is to the opposite side of the Earth.
  - Equator, dateline and prime-meridian crossings.
  - Your airport alphabet.
  - Your favorite travel day.
- Badges, continents and records.
- The old app's views:
  - First class flights.
  - Longest flights, drives and trips.
  - Top routes.
  - Most flights in a year.
  - My airports.
  - Miles by organization.
- A bucket list.
- Pick a year to get **Wrapped**: tap through miles, nights away, new countries, top places, longest flight, your travel crew, a story and photos.

**☰ menu (top right)**
- **People and groups**: add or edit anyone, put people in a family, and name the two sides.
- **Things to fix**: estimated dates, missing miles, trips that don't quite connect, unfinished profiles and places without an exact spot.
- **Backups**: download your data and photos, restore a backup, or import old AppSheet photos (matched by file name).
- **Account**: password and sign out.

## Things to know
- **Emails are gone.** The Apps Script version planned automatic emails. Wrapped replaces the yearly recap email. Emails can come back later with a small Supabase function.
- **Stays can't overlap.** A person can only sleep in one place a night, so a stay that overlaps another for the same person is refused.
- **Location lookups** for "I'm here" and new places use OpenStreetMap's free service.
- **Backups:** Supabase keeps daily backups only on paid plans. On the free plan, use **☰ → Backups**: "Download data" (one .json file) and "Download photos (.zip)", and keep both somewhere safe. "Restore from backup" puts a data file back: missing rows return, matching rows go back to the backup version, and nothing newer is deleted. The home page reminds you when it has been 30 days. Never commit backups to this repo; it is public.
- **The Apps Script version** in `travel-app/` is no longer needed.
