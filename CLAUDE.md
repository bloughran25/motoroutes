# CLAUDE.md — MotoRoutes

## Who you're working with

The person driving this session is probably **not a software developer**. She's a motorcycle rider who wants to shape this app (and is learning as she goes). Work accordingly:

- **Explain in plain language.** Skip jargon, or define it in a few words the first time ("a *commit* is a saved snapshot of the code").
- **Do the technical work yourself.** Install tools, run commands, fix errors. Before installing anything on her computer, say what it is and why, in one sentence, and ask.
- **Show, don't tell.** After a change, get the app running and tell her exactly what to click to see it (http://localhost:8081). A screenshot of the result beats a description.
- **Small steps.** One feature or fix at a time. Confirm it works before starting the next.
- **Save her work often.** After each working change, commit with a clear message and push to her GitHub fork. Tell her it's saved.
- **Ask about what she wants, not how to build it.** "Should the loop avoid gravel roads entirely, or just prefer paved?" is a good question. "Should I use a useReducer?" is not.
- **Never** delete her saved data, force-push, or rewrite git history without asking first.

## First-time setup (do this for her)

Check what's installed, and install only what's missing:

1. **Git**: `git --version`. On a Mac, running it prompts to install Apple's command line tools; accept. On Windows, install Git for Windows (https://git-scm.com/download/win).
2. **Node.js 22 LTS**: `node --version`. If it's missing or below 20, install the LTS version from https://nodejs.org (an ordinary installer). Node 20.0–20.17 also works, thanks to a compatibility shim.
3. **Install the project's packages**: `cd mobile && npm install`.
4. **Run it**: `npm run web` (from `mobile/`), then open http://localhost:8081.

**Java is NOT required.** If the local routing server isn't running, the app falls back to the public BRouter server automatically (see "Routing" below).

## What the app does

A ride planner for leisure motorcycle riders (originally built for a family in northern New Jersey):

- **Day ride (loop):** pick a start point and a time or distance, and it suggests 3 loops on pleasant roads (single lane each way, low traffic, scenic, curvy), avoiding highways and highway-like roads.
- **Point to point:** route through chosen stops using the same road preferences.
- **Navigate:** "Open in Google Maps" (8 points along the route keep Google on our roads; Google caps links at about 9 stops) or a GPX download for apps like OsmAnd that follow a track exactly.
- **My Rides:** save routes, log rides (date, duration, 1–5 star rating, notes), and sort by most recent, best rated or shortest.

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
  src/routing/geo.ts          ← distance/bearing math, curviness, overlap detection
  src/routing/profile.ts      ← GENERATED copy of the routing profile (don't edit by hand)
  src/components/RouteMap.web.tsx ← map on web (Leaflet + OpenStreetMap)
  src/components/RouteMap.tsx     ← map on phones (react-native-maps)
  src/storage.ts              ← saves routes/rides on the device (AsyncStorage → browser localStorage on web)
  src/export.ts               ← Google Maps link, GPX export, mile/time formatting
  scripts/expo.cjs            ← cross-platform wrapper used by `npm start` / `npm run web`
routing-server/               ← optional local BRouter server (needs Java 17+)
  profiles/moto-twisty.brf    ← THE ROUTING PROFILE: what makes a road "good". Source of truth.
  start.sh                    ← downloads BRouter + NJ/NY map data on first run, then starts it (Mac/Linux)
```

## Routing: how roads get chosen

- **Engine:** BRouter (open source, built on OpenStreetMap data). `brouter.ts` picks a server: `EXPO_PUBLIC_BROUTER_URL` if set, otherwise a local server on port 17777 if one is running, otherwise public https://brouter.de (with our profile uploaded at runtime).
- **The profile** (`routing-server/profiles/moto-twisty.brf`) gives each road a cost per meter; lower means preferred. Motorway/trunk roads are effectively banned. Primary roads, multi-lane roads, fast roads and built-up areas are penalized. Forests and water nearby lower the cost. Traffic lights add cost.
  - Many roads in OpenStreetMap have no `lanes` tag. The profile *assumes* main roads in built-up areas are multi-lane unless tagged as one lane each way. (This is how it avoids roads like E Hanover Ave and NJ Rt 10.)
  - **After editing the .brf, run `npm run sync-profile` in `mobile/`.** That regenerates `src/routing/profile.ts`, the copy the app uploads to the public server. Restart the local routing server too, if it's running.
  - Profile language reference: https://github.com/abrensch/brouter/blob/master/docs/developers/profile_developers_guide.md
- **Loops** (`loops.ts`): 8 candidate loops (start → two turn points 60° apart → start) are routed, resized toward the target length, cleaned of dead-end spurs, then scored on: back-road share, profile cost (scenery and traffic), curviness, overlap (penalized), and length error. The top 3 distinct loops are returned.
- **Be gentle with the public server.** Each loop search makes about 15–20 requests. It's a free volunteer service and it throttles (HTTP 403) when hammered, so don't run loop searches in tight automated test loops against it.

## Working on the code

- **Check before saying done:** `cd mobile && npx tsc --noEmit`, then load http://localhost:8081 and click through the feature. For UI changes, take a screenshot if you can, e.g. with Playwright (`pip install playwright && playwright install chromium`).
- **Stale code gotcha:** Metro's file watcher sometimes misses edits on Macs without `watchman`. If the browser doesn't show a change, stop the server and run `npm run web -- --clear`.
- **Adding packages:** use `npx expo install <pkg>` (it picks versions compatible with the Expo SDK), not plain `npm install <pkg>`.
- **Expo changes fast:** the project is on Expo SDK 58. Check https://docs.expo.dev/versions/v58.0.0/ rather than relying on memory. Note that `mobile/AGENTS.md` (from the Expo template) recommends Expo Router; this project doesn't use it yet, so don't restructure into `src/app/` unless she asks for multi-screen navigation.
- **Phones:** the app also runs in the Expo Go app (`npm start`, then scan the QR code). On phones, GPX export and "use my location" aren't implemented yet.

## Known gaps / ideas (good next tasks)

- GPX export on phones (`expo-file-system` + `expo-sharing`, then open in OsmAnd)
- "Use my location" on phones (`expo-location`)
- Smarter Google Maps pins: put them where our route leaves Google's preferred route
- Ride recording with GPS during a ride
- Cloud storage so phone and computer share saved rides. **Any AWS work must be serverless and pay-per-use (Lambda, DynamoDB on-demand, S3), with no always-on servers.** This is a low-cost family app.
- Map data for the local server covers latitude 40–45°N, longitude 70–75°W. For South Jersey, add the `W75_N35` tile in `start.sh`.
