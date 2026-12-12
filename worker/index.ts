import { z } from 'zod';
import { MusicCrateRoom } from './room';
import { enrichTrackMetadata, identifyMusicUrl, MusicProviderError, resolveMusicUrl, searchMusic } from './music';

export { MusicCrateRoom };

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace;
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  YOUTUBE_API_KEY?: string;
}

const registerSchema = z.object({ email: z.string().email().max(200), password: z.string().min(10).max(200), displayName: z.string().trim().min(2).max(80) });
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const collectionSchema = z.object({ name: z.string().trim().min(2).max(120), description: z.string().max(500).default(''), eventDate: z.string().optional().nullable(), visibility: z.enum(['public', 'unlisted']).default('public') });
const submissionSchema = z.object({ title: z.string().trim().min(1).max(200), artist: z.string().trim().min(1).max(200), album: z.string().max(200).default(''), artworkUrl: z.string().url().max(2000).optional(), durationMs: z.number().int().positive().max(36000000).optional(), genre: z.string().max(80).optional(), bpm: z.number().int().min(0).max(300).optional(), musicalKey: z.string().max(30).optional(), energy: z.number().int().min(0).max(100).optional(), explicit: z.boolean().optional(), isrc: z.string().max(30).optional(), sourceUrl: z.string().url().max(2000).optional().or(z.literal('')), platform: z.string().max(40).default('Manual'), contributorName: z.string().trim().max(80).default('Anonymous'), message: z.string().max(500).default('') });
const submissionPatchSchema = z.object({ status: z.enum(['pending', 'approved', 'rejected', 'archived']).optional(), genre: z.string().max(80).optional(), bpm: z.number().int().min(0).max(300).optional(), musicalKey: z.string().max(20).optional(), notes: z.string().max(1000).optional() }).partial();
const musicSearchSchema = z.object({ query: z.string().trim().min(1).max(200), provider: z.enum(['Spotify', 'YouTube', 'iTunes']) });
const musicResolveSchema = z.object({ sourceUrl: z.string().url().max(2000) });
const musicMetadataSchema = z.object({ title: z.string().trim().min(1).max(200), artist: z.string().trim().min(1).max(200), sourceUrl: z.string().url().max(2000).optional().or(z.literal('')) });
const trackYoutubeSourceSchema = z.object({ sourceUrl: z.string().url().max(2000) });
const trackMetadataSchema = z.object({ genre: z.string().max(80).nullable(), bpm: z.number().int().min(0).max(300).nullable(), musicalKey: z.string().max(30).nullable() });

const PASSWORD_ITERATIONS = 100_000;
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`;
const normalise = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (value: string) => normalise(value).replace(/\s+/g, '-').slice(0, 52) || `collection-${crypto.randomUUID().slice(0, 6)}`;

function parseCookies(request: Request) { return Object.fromEntries((request.headers.get('cookie') ?? '').split(';').filter(Boolean).map((value) => { const [key, ...rest] = value.trim().split('='); return [key, decodeURIComponent(rest.join('='))]; })); }
async function digest(value: string) { const data = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return toBase64(new Uint8Array(data)); }
function toBase64(bytes: Uint8Array) { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
function fromBase64(value: string) { const binary = atob(value); return Uint8Array.from(binary, (character) => character.charCodeAt(0)); }
async function hashPassword(password: string) { const salt = crypto.getRandomValues(new Uint8Array(16)); const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: PASSWORD_ITERATIONS, hash: 'SHA-256' }, key, 256); return `pbkdf2$${PASSWORD_ITERATIONS}$${toBase64(salt)}$${toBase64(new Uint8Array(bits))}`; }
async function verifyPassword(password: string, stored: string) { const [, iterations, saltText, hashText] = stored.split('$'); const iterationCount = Number(iterations); if (!Number.isSafeInteger(iterationCount) || iterationCount < 1 || iterationCount > PASSWORD_ITERATIONS || !saltText || !hashText) return false; const salt = fromBase64(saltText); const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iterationCount, hash: 'SHA-256' }, key, 256); return toBase64(new Uint8Array(bits)) === hashText; }
async function body<T>(request: Request, schema: z.ZodSchema<T>) { const parsed = schema.safeParse(await request.json().catch(() => null)); if (!parsed.success) throw new HttpError(400, 'Invalid request', parsed.error.flatten()); return parsed.data; }
class HttpError extends Error { constructor(public status: number, message: string, public details?: unknown) { super(message); } }

async function currentUser(request: Request, env: Env) { const token = parseCookies(request).mc_session; if (!token) return null; const tokenHash = await digest(token); const result = await env.DB.prepare('SELECT users.id, users.email, users.display_name as displayName FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.id = ? AND sessions.expires_at > ?').bind(tokenHash, now()).first<{ id: string; email: string; displayName: string }>(); return result ?? null; }
async function requireUser(request: Request, env: Env) { const user = await currentUser(request, env); if (!user) throw new HttpError(401, 'Authentication required'); return user; }
function sessionCookie(token: string, maxAge: number, secure: boolean) { return `mc_session=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Lax`; }
function rateLimitKey(request: Request) { return request.headers.get('CF-Connecting-IP') ?? 'unknown'; }

async function notify(env: Env, collectionId: string, event: unknown) { try { const stub = env.ROOMS.get(env.ROOMS.idFromName(collectionId)); await stub.fetch('https://room.internal/broadcast', { method: 'POST', body: JSON.stringify(event) }); } catch { /* realtime is an enhancement; writes remain durable */ } }

async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url); const path = url.pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean); const method = request.method;
  if (path[0] === 'health') return json({ ok: true, service: 'musiccrate-api', time: now() });
  if (path[0] === 'auth') {
    if (method === 'POST' && path[1] === 'register') { const input = await body(request, registerSchema); const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(input.email.toLowerCase()).first(); if (exists) throw new HttpError(409, 'An account with that email already exists'); const userId = id('usr'); await env.DB.prepare('INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)').bind(userId, input.email.toLowerCase(), await hashPassword(input.password), input.displayName, now()).run(); return createSession(request, env, userId, { id: userId, email: input.email.toLowerCase(), displayName: input.displayName }); }
    if (method === 'POST' && path[1] === 'login') { const input = await body(request, loginSchema); const user = await env.DB.prepare('SELECT id, email, password_hash as passwordHash, display_name as displayName FROM users WHERE email = ?').bind(input.email.toLowerCase()).first<{ id: string; email: string; passwordHash: string; displayName: string }>(); if (!user || !(await verifyPassword(input.password, user.passwordHash))) throw new HttpError(401, 'Email or password is incorrect'); return createSession(request, env, user.id, { id: user.id, email: user.email, displayName: user.displayName }); }
    if (method === 'POST' && path[1] === 'logout') { const token = parseCookies(request).mc_session; if (token) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await digest(token)).run(); return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0, new URL(request.url).protocol === 'https:') }); }
    if (method === 'GET' && path[1] === 'me') return json({ user: await requireUser(request, env) });
  }
  if (path[0] === 'public') {
    const collection = await env.DB.prepare('SELECT id, name, description, cover_url as coverUrl, event_date as eventDate, visibility, submission_status as submissionStatus, slug FROM collections WHERE slug = ?').bind(path[1] ?? '').first<Record<string, unknown>>();
    if (!collection) throw new HttpError(404, 'Collection not found');
    if (method === 'GET') return json({ collection });
    if (method === 'POST' && path[2] === 'submit') {
      const input = await body(request, submissionSchema);
      if (collection.submissionStatus !== 'open') throw new HttpError(409, 'This collection is not accepting requests');
      const fingerprint = `${normalise(input.title)}::${normalise(input.artist)}`;
      const track = await env.DB.prepare('SELECT id FROM tracks WHERE normalized_title = ? AND normalized_artist = ?').bind(normalise(input.title), normalise(input.artist)).first<{ id: string }>();
      const trackId = track?.id ?? id('trk');
      if (!track) {
        await env.DB.prepare('INSERT INTO tracks (id, title, normalized_title, artist, normalized_artist, album, artwork_url, duration_ms, genre, bpm, musical_key, energy, explicit, isrc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(trackId, input.title, normalise(input.title), input.artist, normalise(input.artist), input.album, input.artworkUrl ?? null, input.durationMs ?? null, input.genre ?? null, input.bpm ?? null, input.musicalKey ?? null, input.energy ?? null, input.explicit ?? false, input.isrc ?? null, now(), now()).run();
      } else {
        await env.DB.prepare("UPDATE tracks SET album = CASE WHEN album = '' THEN ? ELSE album END, artwork_url = COALESCE(artwork_url, ?), duration_ms = COALESCE(duration_ms, ?), genre = COALESCE(genre, ?), bpm = COALESCE(bpm, ?), musical_key = COALESCE(musical_key, ?), energy = COALESCE(energy, ?), explicit = CASE WHEN explicit = 0 THEN COALESCE(?, explicit) ELSE explicit END, isrc = COALESCE(isrc, ?), updated_at = ? WHERE id = ?").bind(input.album, input.artworkUrl ?? null, input.durationMs ?? null, input.genre ?? null, input.bpm ?? null, input.musicalKey ?? null, input.energy ?? null, input.explicit ?? null, input.isrc ?? null, now(), trackId).run();
      }
      const contributorName = input.contributorName || 'Anonymous';
      const generatedContributorId = id('con');
      await env.DB.prepare('INSERT OR IGNORE INTO contributors (id, collection_id, name, created_at) VALUES (?, ?, ?, ?)').bind(generatedContributorId, collection.id, contributorName, now()).run();
      const contributor = await env.DB.prepare('SELECT id FROM contributors WHERE collection_id = ? AND name = ?').bind(collection.id, contributorName).first<{ id: string }>();
      const contributorId = contributor?.id ?? generatedContributorId;
      const submissionId = id('sub');
      await env.DB.prepare('INSERT INTO submissions (id, collection_id, track_id, contributor_id, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(submissionId, collection.id, trackId, contributorId, input.message, 'approved', now()).run();
      if (input.sourceUrl) await env.DB.prepare('INSERT OR IGNORE INTO track_sources (id, track_id, platform, source_url, created_at) VALUES (?, ?, ?, ?, ?)').bind(id('src'), trackId, input.platform, input.sourceUrl, now()).run();
      await notify(env, String(collection.id), { type: 'submission.created', collectionId: collection.id, submissionId, trackId, fingerprint });
      return json({ ok: true, submissionId }, 201);
    }
  }
  if (path[0] === 'music' && method === 'POST' && path[1] === 'search') {
    const input = await body(request, musicSearchSchema);
    try { return json({ provider: input.provider, results: await searchMusic(env, input.provider, input.query) }); }
    catch (error) { if (error instanceof MusicProviderError) throw new HttpError(error.status, error.message); throw error; }
  }
  if (path[0] === 'music' && method === 'POST' && path[1] === 'resolve') {
    const input = await body(request, musicResolveSchema);
    try { return json({ track: await resolveMusicUrl(env, input.sourceUrl) }); }
    catch (error) { if (error instanceof MusicProviderError) throw new HttpError(error.status, error.message); throw error; }
  }
  if (path[0] === 'music' && method === 'POST' && path[1] === 'metadata') {
    const input = await body(request, musicMetadataSchema);
    try { return json({ metadata: await enrichTrackMetadata(env, input.title, input.artist, input.sourceUrl || undefined) }); }
    catch (error) { if (error instanceof MusicProviderError) throw new HttpError(error.status, error.message); throw error; }
  }
  const user = await requireUser(request, env);
  if (path[0] === 'tracks' && path[1] && method === 'PATCH') {
    const input = await body(request, trackMetadataSchema);
    const owned = await env.DB.prepare('SELECT tracks.id FROM tracks WHERE tracks.id = ? AND EXISTS (SELECT 1 FROM submissions JOIN collections ON collections.id = submissions.collection_id WHERE submissions.track_id = tracks.id AND collections.owner_id = ?)').bind(path[1], user.id).first();
    if (!owned) throw new HttpError(404, 'Track not found');
    await env.DB.prepare('UPDATE tracks SET genre = ?, bpm = ?, musical_key = ?, updated_at = ? WHERE id = ?').bind(input.genre ?? null, input.bpm ?? null, input.musicalKey ?? null, now(), path[1]).run();
    return json({ ok: true });
  }
  if (path[0] === 'tracks' && path[1] && path[2] === 'youtube' && method === 'POST') {
    const input = await body(request, trackYoutubeSourceSchema);
    const source = identifyMusicUrl(input.sourceUrl);
    if (source?.provider !== 'YouTube') throw new HttpError(400, 'Choose a valid YouTube video link.');
    const owned = await env.DB.prepare('SELECT tracks.id FROM tracks WHERE tracks.id = ? AND EXISTS (SELECT 1 FROM submissions JOIN collections ON collections.id = submissions.collection_id WHERE submissions.track_id = tracks.id AND collections.owner_id = ?)').bind(path[1], user.id).first();
    if (!owned) throw new HttpError(404, 'Track not found');
    const sourceUrl = `https://music.youtube.com/watch?v=${source.id}`;
    const existing = await env.DB.prepare('SELECT track_id as trackId FROM track_sources WHERE source_url = ?').bind(sourceUrl).first<{ trackId: string }>();
    if (existing && existing.trackId !== path[1]) throw new HttpError(409, 'This YouTube video is already linked to another track.');
    await env.DB.prepare('INSERT INTO track_sources (id, track_id, platform, source_url, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(source_url) DO UPDATE SET created_at = excluded.created_at WHERE track_sources.track_id = excluded.track_id').bind(id('src'), path[1], 'YouTube', sourceUrl, now()).run();
    return json({ ok: true, sourceUrl });
  }
  if (path[0] === 'collections') {
    if (method === 'GET' && path.length === 1) { const result = await env.DB.prepare('SELECT id, name, description, cover_url as coverUrl, event_date as eventDate, visibility, submission_status as submissionStatus, slug, created_at as createdAt FROM collections WHERE owner_id = ? ORDER BY created_at DESC').bind(user.id).all(); return json({ collections: result.results }); }
    if (method === 'POST' && path.length === 1) { const input = await body(request, collectionSchema); const collectionId = id('col'); const createdAt = now(); const collectionSlug = slug(input.name); await env.DB.prepare('INSERT INTO collections (id, owner_id, name, slug, description, event_date, visibility, submission_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(collectionId, user.id, input.name, collectionSlug, input.description, input.eventDate ?? null, input.visibility, 'open', createdAt, createdAt).run(); return json({ collection: { id: collectionId, ...input, slug: collectionSlug, submissionStatus: 'open' } }, 201); }
    const collectionId = path[1]; const owned = await env.DB.prepare('SELECT id FROM collections WHERE id = ? AND owner_id = ?').bind(collectionId, user.id).first(); if (!owned) throw new HttpError(404, 'Collection not found');
    if (method === 'POST' && path[2] === 'crates') {
      const input = await body(request, z.object({ name: z.string().trim().min(2).max(100), description: z.string().max(500).default('') }));
      const collectionTracks = await env.DB.prepare('SELECT track_id as trackId FROM submissions WHERE collection_id = ? GROUP BY track_id ORDER BY MIN(created_at), track_id').bind(collectionId).all<{ trackId: string }>();
      const crateId = id('crate'); const createdAt = now();
      const statements = [
        env.DB.prepare('INSERT INTO crates (id, owner_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(crateId, user.id, input.name, input.description, createdAt, createdAt),
        ...collectionTracks.results.map(({ trackId }, position) => env.DB.prepare('INSERT INTO crate_tracks (crate_id, track_id, position, added_at) VALUES (?, ?, ?, ?)').bind(crateId, trackId, position, createdAt)),
      ];
      await env.DB.batch(statements);
      return json({ crate: { id: crateId, ...input, trackIds: collectionTracks.results.map(({ trackId }) => trackId), createdAt, updatedAt: createdAt } }, 201);
    }
    if (method === 'GET' && path[2] === 'submissions') { const result = await env.DB.prepare("SELECT submissions.id, submissions.status, submissions.message, submissions.created_at as createdAt, tracks.id as trackId, tracks.title, tracks.artist, tracks.album, tracks.artwork_url as artworkUrl, tracks.duration_ms as durationMs, tracks.genre, tracks.bpm, tracks.musical_key as musicalKey, tracks.energy, tracks.explicit, tracks.isrc, contributors.name as contributorName, COALESCE((SELECT platform FROM track_sources WHERE track_id = tracks.id ORDER BY created_at DESC LIMIT 1), 'Manual') as platform, COALESCE((SELECT source_url FROM track_sources WHERE track_id = tracks.id ORDER BY created_at DESC LIMIT 1), '') as sourceUrl FROM submissions JOIN tracks ON tracks.id = submissions.track_id LEFT JOIN contributors ON contributors.id = submissions.contributor_id WHERE submissions.collection_id = ? ORDER BY submissions.created_at DESC").bind(collectionId).all(); return json({ submissions: result.results }); }
    if (method === 'PATCH' && path.length === 2) { const input = await body(request, collectionSchema.partial()); await env.DB.prepare('UPDATE collections SET name = COALESCE(?, name), description = COALESCE(?, description), event_date = COALESCE(?, event_date), visibility = COALESCE(?, visibility), updated_at = ? WHERE id = ? AND owner_id = ?').bind(input.name ?? null, input.description ?? null, input.eventDate ?? null, input.visibility ?? null, now(), collectionId, user.id).run(); return json({ ok: true }); }
    if (method === 'DELETE' && path.length === 2) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM tracks WHERE id IN (SELECT track_id FROM submissions WHERE collection_id = ?) AND NOT EXISTS (SELECT 1 FROM submissions WHERE submissions.track_id = tracks.id AND submissions.collection_id != ?)').bind(collectionId, collectionId),
        env.DB.prepare('DELETE FROM collections WHERE id = ? AND owner_id = ?').bind(collectionId, user.id),
      ]);
      return json({ ok: true });
    }
  }
  if (path[0] === 'submissions' && path[1] && method === 'PATCH') { const input = await body(request, submissionPatchSchema); const owner = await env.DB.prepare('SELECT collections.id as collectionId FROM submissions JOIN collections ON collections.id = submissions.collection_id WHERE submissions.id = ? AND collections.owner_id = ?').bind(path[1], user.id).first<{ collectionId: string }>(); if (!owner) throw new HttpError(404, 'Submission not found'); await env.DB.prepare('UPDATE submissions SET status = COALESCE(?, status), reviewed_at = CASE WHEN ? IS NULL THEN reviewed_at ELSE ? END WHERE id = ?').bind(input.status ?? null, input.status ?? null, now(), path[1]).run(); if (input.genre !== undefined || input.bpm !== undefined || input.musicalKey !== undefined || input.notes !== undefined) await env.DB.prepare('UPDATE tracks SET genre = COALESCE(?, genre), bpm = COALESCE(?, bpm), musical_key = COALESCE(?, musical_key), updated_at = ? WHERE id = (SELECT track_id FROM submissions WHERE id = ?)').bind(input.genre ?? null, input.bpm ?? null, input.musicalKey ?? null, now(), path[1]).run(); await notify(env, owner.collectionId, { type: `submission.${input.status ?? 'updated'}`, submissionId: path[1] }); return json({ ok: true }); }
  if (path[0] === 'crates' && path.length === 2 && method === 'DELETE') {
    const crate = await env.DB.prepare('SELECT id FROM crates WHERE id = ? AND owner_id = ?').bind(path[1], user.id).first();
    if (!crate) throw new HttpError(404, 'Crate not found');
    await env.DB.prepare('DELETE FROM crates WHERE id = ? AND owner_id = ?').bind(path[1], user.id).run();
    return json({ ok: true });
  }
  if (path[0] === 'crates') { if (method === 'GET' && path.length === 1) { const result = await env.DB.prepare("SELECT crates.id, crates.name, crates.description, crates.created_at as createdAt, crates.updated_at as updatedAt, COALESCE(GROUP_CONCAT(crate_tracks.track_id), '') as trackIds FROM crates LEFT JOIN crate_tracks ON crate_tracks.crate_id = crates.id WHERE crates.owner_id = ? GROUP BY crates.id ORDER BY crates.updated_at DESC").bind(user.id).all(); return json({ crates: result.results.map((crate) => ({ ...crate, trackIds: typeof crate.trackIds === 'string' && crate.trackIds ? crate.trackIds.split(',') : [] })) }); } if (method === 'POST' && path.length === 1) { const input = await body(request, z.object({ name: z.string().trim().min(2).max(100), description: z.string().max(500).default('') })); const crateId = id('crate'); await env.DB.prepare('INSERT INTO crates (id, owner_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(crateId, user.id, input.name, input.description, now(), now()).run(); return json({ crate: { id: crateId, ...input, trackIds: [] } }, 201); } if (path[2] === 'tracks' && method === 'POST') { const crate = await env.DB.prepare('SELECT id FROM crates WHERE id = ? AND owner_id = ?').bind(path[1], user.id).first(); if (!crate) throw new HttpError(404, 'Crate not found'); const input = await body(request, z.object({ trackId: z.string(), position: z.number().int().min(0).default(0) })); await env.DB.prepare('INSERT OR REPLACE INTO crate_tracks (crate_id, track_id, position, added_at) VALUES (?, ?, ?, ?)').bind(path[1], input.trackId, input.position, now()).run(); await env.DB.prepare('UPDATE crates SET updated_at = ? WHERE id = ?').bind(now(), path[1]).run(); return json({ ok: true }); } if (path[2] === 'tracks' && path[3] && method === 'DELETE') { await env.DB.prepare('DELETE FROM crate_tracks WHERE crate_id = ? AND track_id = ?').bind(path[1], path[3]).run(); await env.DB.prepare('UPDATE crates SET updated_at = ? WHERE id = ?').bind(now(), path[1]).run(); return json({ ok: true }); } }
  if (path[0] === 'live' && path[1]) { const stub = env.ROOMS.get(env.ROOMS.idFromName(path[1])); return stub.fetch(request); }
  throw new HttpError(404, 'Route not found');
}

async function createSession(request: Request, env: Env, userId: string, user: { id: string; email: string; displayName: string }) { const token = toBase64(crypto.getRandomValues(new Uint8Array(32))); const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(); await env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').bind(await digest(token), userId, expires, now()).run(); return json({ user }, 200, { 'set-cookie': sessionCookie(token, 60 * 60 * 24 * 30, new URL(request.url).protocol === 'https:') }); }

export default { async fetch(request: Request, env: Env): Promise<Response> { try { if (new URL(request.url).pathname.startsWith('/api/v1/')) return await handleApi(request, env); return env.ASSETS.fetch(request); } catch (error) { if (error instanceof HttpError) return json({ error: error.message, details: error.details }, error.status); console.error(error); return json({ error: 'Internal server error' }, 500); } } };
