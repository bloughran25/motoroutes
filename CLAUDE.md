# CLAUDE.md — Biker's Detour (formerly MotoRoutes)

The app's name is **Biker's Detour** (her choice, "for now"). Its subtitle is "Let's get lost together..." The repository, web address and saved-data keys keep the old name on purpose: changing them would break her link or hide her saved rides.

## Who you're working with

The person driving this session is probably **not a software developer**. She's a motorcycle rider who wants to shape this app (and is learning as she goes). Work accordingly:

- **Explain in plain language.** Skip jargon, or define it in a few words the first time ("a *commit* is a saved snapshot of the code").
- **Do the technical work yourself.** Install tools, run commands, fix errors. Before installing anything on her computer, say what it is and why, in one sentence, and ask.
- **Show, don't tell.** After a change, tell her exactly where to look to see it: her published app on her phone, or http://localhost:8081 on a computer. A screenshot of the result beats a description.
- **Small steps.** One feature or fix at a time. Confirm it works before starting the next.
- **Save her work often.** After each working change, commit with a clear message and push to her GitHub fork (to `main`, so it publishes). Tell her it's saved.
- **Ask about what she wants, not how to build it.** "Should the loop avoid gravel roads entirely, or just prefer paved?" is a good question. "Should I use a useReducer?" is not.
- **Never** delete her saved data, force-push, or rewrite git history without asking first.

## Is she on her phone? (likely)

She mostly works from the **Claude app on her iPhone**, which runs you in a cloud environment with her GitHub fork checked out. In that case:

- **She cannot open `localhost`.** Your dev server lives in the cloud machine, not on her phone. Don't tell her to open http://localhost:8081.
- **Her live app is GitHub Pages:** `https://<her-github-username>.github.io/<repo-name>/`, usually `.../motoroutes/`. Work out the username from `git remote get-url origin`. `.github/workflows/deploy-web.yml` rebuilds and publishes it on **every push to `main`** in about 2 minutes. That's how she sees your changes.
- **Workflow for each change:**
  1. Make the change.
  2. Check it yourself, since she can't easily: run `cd mobile && npm ci && npx tsc --noEmit && npx expo export --platform web`. If you can, also start `npm run web` and take a phone-sized screenshot with Playwright (viewport ~390×844), and share it with her.
  3. Commit with a plain-English message.
  4. **Get it onto `main`:** push to `main` directly if you can. If your environment makes you work on a branch, open a pull request and merge it yourself if you're able to. Otherwise, give her the PR link and step-by-step instructions: "Open this link, scroll down, tap the green **Merge pull request** button, then **Confirm merge**."
  5. Tell her: "In about 2 minutes, reopen Biker's Detour from your home screen (or pull down to refresh) and you'll see …". Be specific about what to look for.
- **If the deploy fails**, she'll see a red ❌ on the Actions tab. Read the failing run's logs if you can (e.g. `gh run view --log-failed`), or ask her for a screenshot of the error. Then fix it and push again.
- **First-time setup** (fork, enable Actions, set Pages source to "GitHub Actions", first run): it's in README.md under "One-time setup". If her app link 404s, that setup probably isn't finished. Walk her through it one step at a time, in Safari, using **Request Desktop Website** (aA menu) if GitHub's mobile layout hides Settings.
- On the published site, routing always uses the public BRouter server (see "Routing"). Be gentle with it.
- Saved rides live in her phone's browser storage for that site. Changing the storage keys or data shapes in `src/storage.ts` can make her saved rides disappear: migrate old data instead, and warn her before any change that touches saved data.

## First-time setup on a computer (do this for her)

Check what's installed, and install only what's missing:

1. **Git**: `git --version`. On a Mac, running it prompts to install Apple's command line tools; accept. On Windows, install Git for Windows (https://git-scm.com/download/win).
2. **Node.js 22 LTS**: `node --version`. If it's missing or below 20, install the LTS version from https://nodejs.org (an ordinary installer). Node 20.0–20.17 also works, thanks to a compatibility shim.
3. **Install the project's packages**: `cd mobile && npm install`.
4. **Run it**: `npm run web` (from `mobile/`), then open http://localhost:8081.

**Java is NOT required.** If the local routing server isn't running, the app falls back to the public BRouter server automatically (see "Routing" below).

## What the app does

A ride planner for leisure motorcycle riders (originally built for a family in northern New Jersey):

- **Day ride:** pick a start point, full loop or out and back, and a time or distance, and it suggests up to 6 loops on pleasant roads (single lane each way, low traffic, scenic, curvy), avoiding highways and highway-like roads.
- **Point to point:** route through chosen stops using the same road preferences.
- **Navigate:** "Ride with Google Maps" starts Google's turn-by-turn directions from where the phone is, going to the route's start first; "Preview in Google Maps" shows just the route (split into parts, see Routing) or a GPX download for apps like OsmAnd that follow a track exactly.
- **Places to stop:** waterfalls, views, historic sites and hikes under 2 miles (total walk) near the chosen ride (`src/places.ts`, `PlacesAlong.tsx`). The list, `mobile/public/places.json`, is GENERATED by `routing-server/road-data/places.py` from Overture Maps; historic sites are picked by name because the raw data is messy. Fix a wrong entry in that script, not in the JSON.
- **Favor rides with places to stop** (switch): `placesBonus` raises a ride's ranking; it never relaxes the road rules.
- **Stop for casual food** (switch + hours): casual, non-chain places near the ride, reached within 15 minutes of the time she enters (`FoodAlong.tsx`, data in `mobile/public/food`, also from `places.py`). The data has no ratings or opening hours, so each has a Google link.
- **Home screen icon:** `mobile/public/index.html`, `manifest.json` and `icons/`. It deliberately opens in the browser rather than as a standalone web app, because on iPhones that would have separate storage and hide her saved rides.
- **Saved starts:** up to 2 named start points (`MAX_PLACES`), stored only on her device.
- **Backup** (bottom of My Rides; `src/backup.ts`, `BackupBox.tsx`): saves routes, ride logs and starts to one file through the share sheet, and loads it back. Loading only adds, never removes or overwrites. Old files must keep loading, so if a saved shape changes, handle both.
- **My Rides:** save routes, log rides (date, duration, 1–5 star rating, notes; each log can be edited), and sort by most recent, best rated or shortest.

## Project layout

```
CLAUDE.md                     ← you are here
README.md                     ← human-facing quick start
mobile/                       ← the app (Expo / React Native + TypeScript; runs on web, iOS, Android)
  App.tsx                     ← top bar + tabs (Plan / My Rides). No Expo Router yet.
  src/screens/PlanScreen.tsx  ← loop finder + point-to-point planner
  src/screens/RidesScreen.tsx ← saved routes and ride logs
  src/routing/loops.ts        ← loop generator and scoring (the "smart" part)
  src/routing/brouter.ts      ← talks to the routing server; picks local or public server
  src/routing/local.ts        ← finds routes on the device from the road tiles
  public/roads/               ← GENERATED road tiles (see Routing)
  src/routing/geo.ts          ← distance/bearing math, curviness, overlap detection
  src/routing/profile.ts      ← GENERATED copy of the routing profile (don't edit by hand)
  src/components/RouteMap.web.tsx ← map on web (Leaflet + OpenStreetMap)
  src/components/RouteMap.tsx     ← map on phones (react-native-maps)
  src/storage.ts              ← saves routes/rides/starts on the device (AsyncStorage → browser localStorage on web)
  src/export.ts               ← Google Maps link, GPX export, mile/time formatting
  scripts/expo.cjs            ← cross-platform wrapper used by `npm start` / `npm run web`
  app.config.js               ← reads EXPO_BASE_URL so the web build works under /<repo-name>/ on GitHub Pages
.github/workflows/deploy-web.yml ← on push to main: type-check, build web, publish to GitHub Pages
routing-server/               ← optional local BRouter server (needs Java 17+)
  profiles/moto-twisty.brf    ← THE ROUTING PROFILE: what makes a road "good". Source of truth.
  start.sh                    ← downloads BRouter + NJ/NY map data on first run, then starts it (Mac/Linux)
```

## Routing: how roads get chosen

- **On the device first** (`src/routing/local.ts`): the website ships small road-data tiles (`mobile/public/roads`, longitude 73–76°W, latitude 40–45°N: North Jersey, eastern PA/NY, the Adirondacks) and the browser finds routes itself. Fast, free, and no server to be overloaded. Round trips penalize roads already ridden, so loops don't double back.
  - **Rebuild the tiles with `routing-server/road-data/build.sh`** after editing the profile, to cover a bigger area, or to refresh map data (Java 17+ and Python 3, about 2 minutes). Tile format is described in `road-data/pack.py`. Driveways and parking lots are left out.
- **Fallback engine, outside that area:** BRouter (open source, built on OpenStreetMap data). `brouter.ts` picks a server: `EXPO_PUBLIC_BROUTER_URL` if set, otherwise a local server on port 17777 if one is running, otherwise public https://brouter.de (with our profile uploaded at runtime).
- **The profile** (`routing-server/profiles/moto-twisty.brf`) gives each road a cost per meter; lower means preferred. Motorway/trunk roads are effectively banned. Primary roads, multi-lane roads, fast roads and built-up areas are penalized. Forests and water nearby lower the cost. Traffic lights add cost.
  - Many roads in OpenStreetMap have no `lanes` tag. The profile *assumes* main roads in built-up areas are multi-lane unless tagged as one lane each way. (This is how it avoids roads like E Hanover Ave and NJ Rt 10.)
  - **After editing the .brf, run `npm run sync-profile` in `mobile/`.** That regenerates `src/routing/profile.ts`, the copy the app uploads to the public server. Then rebuild the road tiles (above), which is what the app mostly uses. Restart the local routing server too, if it's running.
  - Profile language reference: https://github.com/abrensch/brouter/blob/master/docs/developers/profile_developers_guide.md
- **Her rules for a ride:** at least 90% on roads of **40 mph or less with one lane each way** (`MIN_CALM`, shown as `calmShare`), true loops, 6 choices, and nothing she has already saved. Many roads have no recorded limit; those are judged by road type (`kind()` in `ExtractRoads.java`).
- **Exception she asked for:** around Indian Lake NY (`MAIN_OK_AREA` in `local.ts`), main roads such as Rt 28 and 30 (climbing lanes included) are allowed but used as little as possible. Ride times assume 40-45 mph on them (`MAIN_OK_MPS`). Freeways still never.
- **No highways, ever.** Freeways (287, 80...) are never routed; main highways (Rt 10, Rt 46...: the `MAIN` flag) only for up to 0.1 mile at a time (`MAX_HIGHWAY_M`). Loops that break this, or where we predict Google would, are never offered, not even as a fallback. Google Maps stops are kept 90 m away from highways, because Google snaps a stop on a bridge onto the highway underneath.
- **No dirt roads, ever** (`UNPAVED` in `local.ts`): roads recorded as unpaved are closed to every kind of ride. A start on a dirt road moves to the nearest paved one. Roads with no recorded surface are assumed paved.
- **Loops** (`loops.ts`): loop shapes in up to 16 directions (start → two turn points → start) are routed, resized toward the target length, cleaned of dead-end spurs and scored. A true loop has at most ~20% on roads used twice and is within 20% of the requested hours (35% from the server) or inside the mile range. If none qualifies, the closest alternatives are shown and the screen says what's wrong (`loopProblem`).
- **Out and back** (`RideShape` 'outback'): one turnaround (or two close together) and a mild penalty for reusing roads, so the way back takes side roads as little loops. Meant for short rides, and offered when a full-loop search finds fewer than 3 that fit (common around Indian Lake).
- **Google Maps takes the fastest road between stops**, so a calm loop with too few stops turns into a highway ride. `addPins` (`local.ts`) predicts where Google would leave our route and puts stops there. Google allows about 9 per link, so longer rides are split into parts (`parts.ts`, `MapsButtons.tsx`).
- **Be gentle with the public server.** Outside our area, each loop search makes about 15–40 requests. It's a free volunteer service and it throttles (HTTP 403) when hammered, so don't run loop searches in tight automated test loops against it.

## Working on the code

- **Check before saying done:** `cd mobile && npx tsc --noEmit`, then load http://localhost:8081 and click through the feature. For UI changes, take a screenshot if you can, e.g. with Playwright (`pip install playwright && playwright install chromium`).
- **Stale code gotcha:** Metro's file watcher sometimes misses edits on Macs without `watchman`. If the browser doesn't show a change, stop the server and run `npm run web -- --clear`.
- **Adding packages:** use `npx expo install <pkg>` (it picks versions compatible with the Expo SDK), not plain `npm install <pkg>`.
- **Expo changes fast:** the project is on Expo SDK 58. Check https://docs.expo.dev/versions/v58.0.0/ rather than relying on memory. Note that `mobile/AGENTS.md` (from the Expo template) recommends Expo Router; this project doesn't use it yet, so don't restructure into `src/app/` unless she asks for multi-screen navigation.
- **Phone layout matters most.** She uses the app on an iPhone (the published web version). Check new UI at phone width (~390px): `PlanScreen` puts the map on top and the form below when the window is narrower than 820px. Keep tap targets large.
- **Expo Go:** the app also runs in the Expo Go app (`npm start`, then scan the QR code). On phones, GPX export and "use my location" aren't implemented yet.

## Known gaps / ideas (good next tasks)

- GPX export on phones (`expo-file-system` + `expo-sharing`, then open in OsmAnd)
- "Use my location" on phones (`expo-location`)
- Smarter Google Maps pins: put them where our route leaves Google's preferred route
- Ride recording with GPS during a ride
- Cloud storage so phone and computer share saved rides. **Any AWS work must be serverless and pay-per-use (Lambda, DynamoDB on-demand, S3), with no always-on servers.** This is a low-cost family app.
- Map data for the local server covers latitude 40–45°N, longitude 70–75°W. For South Jersey, add the `W75_N35` tile in `start.sh`.
