# 🏍 MotoRoutes

Plan relaxing motorcycle day rides. Tell it where you're starting and how long you want to ride, and it suggests loops on quiet, scenic, single-lane roads, staying away from highways and busy four-lane roads. You can save the rides you like and keep notes on how they went.

## Getting started (no programming experience needed)

You'll use **Claude Code** to do the technical parts for you.

1. **Make your own copy on GitHub.** Go to https://github.com/bloughran618/motoroutes and click **Fork** (top right), then **Create fork**. You now have your own copy to change as much as you like.
2. **Open Claude Code** and tell it:

   > Please clone my fork of MotoRoutes from GitHub (https://github.com/YOUR-USERNAME/motoroutes), set it up on this computer, and start the app so I can see it.

   Claude reads the `CLAUDE.md` file in this project to learn how everything works. It may ask permission to install a couple of free tools (Git and Node.js). Say yes.
3. **Open the app** in your web browser at **http://localhost:8081** once Claude says it's running.

### Making changes

Just describe what you want in everyday words. For example:

- "When I search for a 2-hour ride, I'd like to see 5 options instead of 3."
- "Add a place in the ride log to note where we stopped for lunch."
- "The loops keep using Route 513 near Chester. Can you make the app avoid it?"
- "Make the buttons bigger and easier to tap."

Claude makes the change, shows you how to see it in the app, and saves it to your GitHub copy.

**Tip:** if the app looks wrong or stops working, tell Claude exactly what you see. A screenshot helps.

## How it works (for the curious)

- **Maps and roads** come from [OpenStreetMap](https://www.openstreetmap.org), a free map made by volunteers.
- **Routes** are calculated by [BRouter](https://brouter.de) with a custom "motorcycle scenic" profile. It prefers two-lane country roads and roads near forests and water, and avoids highways, multi-lane roads, busy towns and traffic lights.
- **Navigation:** send a route to Google Maps, or download a GPX file for a navigation app like OsmAnd.
- **Your saved rides** stay on your own computer or phone.

## For developers

```sh
cd mobile
npm install
npm run web          # http://localhost:8081
npx tsc --noEmit     # type-check
```

- Optional local routing server (Java 17+): `./routing-server/start.sh`. Without it, the app uses the public BRouter server.
- See [CLAUDE.md](CLAUDE.md) for the architecture, the routing profile and conventions.
