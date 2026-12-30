# 🏍 Biker's Detour

Plan relaxing motorcycle day rides. Tell it where you're starting and how long you want to ride, and it suggests loops on quiet, scenic, single-lane roads, staying away from highways and busy four-lane roads. You can save the rides you like and keep notes on how they went.

## Use the app on your iPhone

Open **https://bloughran618.github.io/motoroutes/** in Safari. To keep it like an app:

1. Tap the **Share** button (the square with an arrow pointing up).
2. Scroll down and tap **Add to Home Screen**, then **Add**.

Now it opens from your home screen like any other app. Your saved rides stay on your phone.

> Working on your own copy? Your version will be at `https://YOUR-GITHUB-USERNAME.github.io/motoroutes/` once you've done the setup below.

## Change the app yourself, from your iPhone (no programming experience needed)

You describe what you want in everyday words. **Claude Code** in the Claude app writes the code, and your changes show up in your own copy of the app a couple of minutes later.

### One-time setup (about 10 minutes, all on your phone)

You'll need a free **GitHub** account, the website where the app's code lives. If you don't have one, sign up at https://github.com/signup in Safari.

1. **Make your own copy of the code** ("fork" it):
   - In Safari, go to **https://github.com/bloughran618/motoroutes** and sign in.
   - Tap **Fork**, then **Create fork**. If you don't see Fork, rotate the phone sideways, or tap the **aA** button in the address bar and choose **Request Desktop Website**.
2. **Turn on automatic publishing** in your copy:
   - Still in Safari, on *your* copy (it says `YOUR-USERNAME/motoroutes` at the top), tap the **Actions** tab.
   - Tap the green button **"I understand my workflows, go ahead and enable them"**.
   - Go to **Settings**, then **Pages** (in the left-hand menu; use Request Desktop Website if you can't find it).
   - Under **Build and deployment → Source**, choose **GitHub Actions**.
3. **Publish it the first time:**
   - Go back to the **Actions** tab and tap **Deploy web app** in the list.
   - Tap **Run workflow**, then the green **Run workflow** button.
   - Wait about 2 minutes until a green checkmark ✅ appears.
   - Open **https://YOUR-USERNAME.github.io/motoroutes/**. That's *your* app. Add it to your home screen as described above.
4. **Connect Claude Code to GitHub:**
   - Open the **Claude** app and start a **Claude Code** session.
   - When it asks, connect your GitHub account and choose your **motoroutes** repository.

### Making changes

In Claude Code, describe what you want. For example:

- "When I search for a 2-hour ride, I'd like to see 5 options instead of 3."
- "Add a place in the ride log to note where we stopped for lunch."
- "The loops keep using Route 513 near Chester. Can you make the app avoid it?"
- "Make the buttons bigger and easier to tap."

Claude reads the `CLAUDE.md` file in this project to learn how everything works. It makes the change, checks it, and publishes it to your copy. Sometimes it will ask you to tap **Merge** on GitHub to publish; it will tell you exactly where.

**About 2 minutes later, reopen the app from your home screen** (or pull down to refresh) to see the change.

**Tips:**
- One change at a time works best. Try it out, then ask for the next thing.
- If something looks wrong, tell Claude exactly what you see. A screenshot helps.
- Everything is saved in your GitHub copy, so a change can always be undone. Just ask Claude to "undo the last change".

### Prefer a laptop?

Open Claude Code on the computer and say:

> Please clone my fork of MotoRoutes from GitHub (https://github.com/YOUR-USERNAME/motoroutes), set it up on this computer, and start the app so I can see it.

It may ask permission to install a couple of free tools (Git and Node.js). Say yes. Then open **http://localhost:8081**.

## How it works (for the curious)

- **Maps and roads** come from [OpenStreetMap](https://www.openstreetmap.org), a free map made by volunteers.
- **Routes** near home (North Jersey up through the Adirondacks) are worked out right on your phone, from road data that comes with the app. Farther away, the free [BRouter](https://brouter.de) service does it. Both prefer two-lane country roads and roads near forests and water, and avoid highways, multi-lane roads, busy towns and traffic lights.
- **Navigation:** tap "Ride with Google Maps" for spoken directions, or download a GPX file for a navigation app like OsmAnd.
- **Your saved rides** stay on your own computer or phone.
- **Publishing:** every change saved to `main` is automatically built and published to GitHub Pages (`.github/workflows/deploy-web.yml`).

## For developers

```sh
cd mobile
npm install
npm run web          # http://localhost:8081
npx tsc --noEmit     # type-check
```

- Optional local routing server (Java 17+): `./routing-server/start.sh`. Without it, the app uses the public BRouter server.
- See [CLAUDE.md](CLAUDE.md) for the architecture, the routing profile and conventions.
