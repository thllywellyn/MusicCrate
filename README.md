<div align="center">
  <img src="./public/musiccrate-logo.png" alt="MusicCrate" width="720">

  <p><strong>Collect. Curate. Create your crate.</strong></p>

  <p>
    A collaborative music collection and DJ crate preparation platform
    for events, communities, and selectors.
  </p>
</div>

---

## What MusicCrate does

MusicCrate turns a shareable collection link into a practical track workflow:

- **Collect** track suggestions through public or unlisted pages
- **Curate** submissions in collections and the shared music library
- **Prepare** ordered DJ crates with searchable metadata
- **Export** crate references as CSV or M3U
- **Collaborate** through collection rooms backed by Durable Objects

MusicCrate handles metadata and reference links only. It does not stream,
download, rehost, or redistribute copyrighted audio.

---

## Highlights

| Feature | Description |
| --- | --- |
| Public collections | Accept track suggestions through a link or QR code |
| Music library | Centralise track details, sources, artwork, genre, BPM, and key |
| DJ crates | Build ordered crates and add or remove tracks |
| Provider search | Resolve metadata and links from iTunes, Apple Music, Spotify, YouTube, and Deezer |
| Exports | Generate CSV or M3U crate references |
| Collaboration | Use real-time collection rooms for shared workspace updates |
| Cloud storage | Persist workspace data in Cloudflare D1 and Durable Objects |

---

## Preview

<div align="center">
  <img src="./public/llywellyn-labs-white.png" alt="Llywellyn Labs" width="420">
</div>

---

## Built with

<div align="center">

React · TypeScript · Vite · Cloudflare Workers · D1 · Durable Objects · Zod · Vitest

</div>

---

## Quick start

### Prerequisites

- Node.js 18 or newer
- npm
- A Cloudflare account for deployment

### Run locally

```bash
npm install
npm run dev
```

This starts:

- the Vite app at `http://127.0.0.1:5173`
- the Worker API at `http://127.0.0.1:8787`
- the local D1 database with all migrations applied

Create an administrator account in the app before creating collections or
crates. No sample content is loaded.

To run the Worker separately:

```bash
npm run dev:worker
npm run db:migrate
```

---

## Core workflow

1. Create a collection.
2. Share the public collection page or download its QR code.
3. Contributors submit tracks.
4. Review tracks and organise them in the music library.
5. Create a crate from a collection or add tracks to an existing crate.
6. Export a CSV or M3U reference list for DJ software.

Deleting a collection removes its collection associations. Tracks continue to
exist in the library while another collection still uses them. Deleting a crate
removes the crate and its track order without deleting library tracks.

---

## Provider integrations

| Provider | Configuration |
| --- | --- |
| iTunes / Apple Music | No API key required |
| Spotify | `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` |
| YouTube | `YOUTUBE_API_KEY` |
| Deezer | Used for public track metadata where available |

Copy `.dev.vars.example` to `.dev.vars` for local provider credentials:

```bash
cp .dev.vars.example .dev.vars
```

On Windows, create the file by copying `.dev.vars.example` as `.dev.vars`.
Credentials are read by the Worker only and must never be committed or exposed
to browser environment variables.

Restart the development server after changing `.dev.vars`.

Provider behaviour:

- iTunes search and Apple Music link resolution require no credentials
- Spotify audio analysis is optional; missing BPM or key values remain editable
- YouTube lookup requires an API key
- Deezer may provide duration, BPM, ISRC, or genre when available
- Missing BPM and key values are never guessed
- Genre, BPM, and key are included in supported exports

---

## Cloudflare deployment

Before deploying, replace project-specific resource names and identifiers in
`wrangler.jsonc` with values from the target Cloudflare account.

```bash
# Create and migrate the D1 database
npx wrangler d1 create musiccrate-db
npx wrangler d1 migrations apply musiccrate-db --remote

# Store optional provider credentials
npx wrangler secret put SPOTIFY_CLIENT_ID
npx wrangler secret put SPOTIFY_CLIENT_SECRET
npx wrangler secret put YOUTUBE_API_KEY

# Build and deploy
npm run deploy
```

Configure the production route and Durable Object bindings in `wrangler.jsonc`
before deploying. The initial migration creates `MusicCrateRoom` with SQLite
storage for Durable Objects.

Set `VITE_WORKER_PROXY_TARGET` when the local Worker uses an address other than
`http://127.0.0.1:8787`.

---

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Apply local migrations and start the frontend and Worker |
| `npm run dev:worker` | Start the local Worker only |
| `npm run db:migrate` | Apply local D1 migrations |
| `npm run build` | Type-check and build the app |
| `npm run preview` | Preview the production build |
| `npm run typecheck` | Type-check the React app |
| `npm run typecheck:worker` | Type-check the Worker |
| `npm run test` | Run the Vitest suite |
| `npm run deploy` | Build and deploy with Wrangler |

---

## Project structure

```text
public/              Brand artwork and app icons
src/                 React application and reusable UI
worker/              Worker API and Durable Object implementation
migrations/          D1 database migrations
tests/               Vitest tests
```

The Worker exposes versioned endpoints under `/api/v1`. Collection rooms use
Durable Objects over WebSockets.

---

## Security

- Administrator passwords are hashed with PBKDF2
- Sessions use HTTP-only, Secure, SameSite cookies
- Session identifiers are hashed before D1 storage
- Private API routes enforce ownership checks
- Public inputs are validated with Zod
- Provider credentials belong in Worker secrets
- Streaming and copyrighted file downloads are out of scope

---

## License

MIT. See [LICENSE](./LICENSE).
