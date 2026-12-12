# MusicCrate by Llywellyn Labs

Collect. Curate. Create your crate.

MusicCrate is an open-source collection and DJ crate preparation platform. It helps event organisers, DJs and communities collect track picks through one shareable link or QR code, view tracks by collection, add them directly to crates, and export references for DJ software.

MusicCrate does not stream, download, rehost or redistribute copyrighted audio.

## Run locally

```bash
npm install
npm run dev
```

`npm run dev` applies local D1 migrations, starts the Cloudflare Worker API on port `8787`, and starts Vite on port `5173`. Open `http://localhost:5173`, then create an administrator account from the workspace. Collections, tracks and crates persist in the local D1 database. No sample content is preloaded.

The Worker can also be started separately with `npm run dev:worker`; run `npm run db:migrate` when starting it independently for the first time.

To enable provider search and link resolution locally, copy `.dev.vars.example` to `.dev.vars` and fill in the credentials for the providers you use: Spotify uses `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`; YouTube uses `YOUTUBE_API_KEY`. Public iTunes catalog search and Apple Music link lookup need no Apple device, account, or developer key. Restart `npm run dev` after changing credentials. Credentials are read by the Worker only; do not add them to Vite-prefixed variables or commit `.dev.vars`.

The core workflow is:

1. Create a collection from Overview or Collections.
2. Open its public page or download its QR code.
3. Add a track directly to the collection as a contributor.
4. Open a collection to view its tracks.
5. Create a crate from all tracks in that collection, or add tracks to an existing crate.
6. Export CSV or M3U references.

Deleting a collection removes its tracks from that collection. A track stays in the shared library when another collection still contains it; otherwise it is removed, including from crates. Deleting a crate removes only that crate and its track list; library tracks remain.

## Cloudflare deployment

1. Create a D1 database named `musiccrate-db` and replace `database_id` in `wrangler.jsonc`.
2. Apply the schema with `npx wrangler d1 migrations apply musiccrate-db --remote`.
3. Add provider credentials as Worker secrets when integrations are enabled; never expose them to the browser.
4. The Worker custom domain is `https://crate.sana.codes`; keep the `sana.codes` zone active in the same Cloudflare account.
5. To connect automatic deployments, open the Worker’s **Settings > Builds** in Cloudflare and connect [thllywellyn/MusicCrate](https://github.com/thllywellyn/MusicCrate). Set the production branch to `main`, the root directory to the repository root, and the build command to `npm run build`; the deploy command can remain `npx wrangler deploy`.
6. Build and deploy manually with `npm run deploy`.

The initial Durable Object migration creates `MusicCrateRoom` with SQLite storage, which is required for new Durable Object namespaces on Cloudflare's Free plan. Do not edit a migration tag after it has been applied; use a new migration tag for subsequent class changes.

The Worker exposes versioned endpoints under `/api/v1`. Durable Objects provide collection-scoped WebSocket rooms, with writes remaining durable if a socket disconnects. Set `VITE_WORKER_PROXY_TARGET` if your local Worker runs on a different address.

## Provider integrations

The public iTunes catalog provides no-key search, genre, album, artwork, duration, and explicitness data, and resolves Apple Music links without an Apple developer account. Spotify search and track-link resolution require client credentials; Spotify audio analysis is best-effort and may be unavailable, so BPM and key can be edited in the Music Library. YouTube search and link resolution require an API key. Collection-to-crate creation automatically searches for high-confidence YouTube Music links and uses them as track sources; adding a track to an existing crate does the same. In the Music Library, you can preview candidates and choose a link manually, or open YouTube Music search if the API key is unavailable. Deezer track links can provide duration and sometimes BPM/ISRC, with album genre when available. Missing BPM/key values are never guessed. Genre, BPM, and key are included in CSV and M3U crate exports.

## Project layout

```text
src/                 React dashboard, public contributor flow and reusable UI
worker/              Cloudflare Worker API and Durable Object room
migrations/          D1 SQL migrations
tests/               Vitest coverage for core domain utilities
```

## Security notes

- Administrator passwords are hashed with PBKDF2 on the Worker.
- Sessions use HTTP-only, Secure, SameSite cookies and hashed session identifiers in D1.
- Private API routes enforce ownership checks.
- Public inputs are validated with Zod.
- Provider credentials belong in Cloudflare secrets.
- Streaming audio and copyrighted downloads are intentionally out of scope.

## License

MIT — see [LICENSE](./LICENSE).
