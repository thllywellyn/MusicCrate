export type MusicProvider = 'Spotify' | 'YouTube' | 'Apple Music' | 'Deezer';
export type MusicSearchProvider = 'Spotify' | 'YouTube' | 'iTunes';

export interface MusicProviderEnv {
  SPOTIFY_CLIENT_ID?: string;
  SPOTIFY_CLIENT_SECRET?: string;
  YOUTUBE_API_KEY?: string;
}

export interface MusicTrackResult {
  id: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  durationMs?: number;
  genre?: string;
  bpm?: number;
  musicalKey?: string;
  energy?: number;
  explicit?: boolean;
  isrc?: string;
  platform: MusicProvider;
  sourceUrl: string;
}

export interface MusicMetadataResult {
  album?: string;
  artworkUrl?: string;
  durationMs?: number;
  genre?: string;
  bpm?: number;
  musicalKey?: string;
  energy?: number;
  explicit?: boolean;
  isrc?: string;
  sources: string[];
  warnings: string[];
}

export class MusicProviderError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface SpotifyTokenResponse { access_token: string; token_type: string; expires_in: number }
interface SpotifyTrack {
  id: string;
  name: string;
  artists: { name: string }[];
  album: { name: string; images?: { url: string }[] };
  duration_ms: number;
  external_urls: { spotify: string };
  external_ids?: { isrc?: string };
  explicit?: boolean;
}
interface SpotifySearchResponse { tracks?: { items?: SpotifyTrack[] } }
interface SpotifyAudioFeatures { tempo?: number; key?: number; mode?: number; energy?: number }
interface YouTubeSearchResponse {
  items?: { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string; thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } } } }[];
}
interface YouTubeVideoResponse {
  items?: { id: string; snippet?: { title?: string; channelTitle?: string; thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } } }; contentDetails?: { duration?: string } }[];
}
interface DeezerTrack {
  id: number;
  title: string;
  title_short?: string;
  link: string;
  duration: number;
  bpm?: number;
  isrc?: string;
  explicit_lyrics?: boolean;
  artist?: { name?: string };
  album?: { id?: number; title?: string; cover_medium?: string };
}
interface DeezerAlbum { genres?: { data?: { name?: string }[] }; release_date?: string }
interface ITunesTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
  trackViewUrl?: string;
  trackExplicitness?: string;
  releaseDate?: string;
}
interface ITunesResponse { results?: ITunesTrack[] }

export async function searchMusic(env: MusicProviderEnv, provider: MusicSearchProvider, query: string): Promise<MusicTrackResult[]> {
  const term = query.trim();
  if (!term) throw new MusicProviderError(400, 'Enter a track or artist to search.');

  if (provider === 'Spotify') {
    const token = await getSpotifyToken(env);
    const url = new URL('https://api.spotify.com/v1/search');
    url.search = new URLSearchParams({ q: term, type: 'track', limit: '10' }).toString();
    const data = await fetchJson<SpotifySearchResponse>(url, { headers: { authorization: `Bearer ${token}` } }, 'Spotify');
    return (data.tracks?.items ?? []).map(mapSpotifyTrack);
  }

  if (provider === 'YouTube') {
    const key = requireCredential(env.YOUTUBE_API_KEY, 'YOUTUBE_API_KEY', 'YouTube');
    const url = new URL('https://www.googleapis.com/youtube/v3/search');
    url.search = new URLSearchParams({ part: 'snippet', type: 'video', videoCategoryId: '10', maxResults: '10', q: term, key }).toString();
    const data = await fetchJson<YouTubeSearchResponse>(url, {}, 'YouTube');
    return (data.items ?? []).flatMap((item) => {
      const videoId = item.id?.videoId;
      const title = item.snippet?.title;
      if (!videoId || !title) return [];
      return [{
        id: videoId,
        title,
        artist: item.snippet?.channelTitle ?? '',
        album: '',
        artworkUrl: item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? '',
        platform: 'YouTube' as const,
        sourceUrl: `https://music.youtube.com/watch?v=${videoId}`,
      }];
    });
  }

  const url = new URL('https://itunes.apple.com/search');
  url.search = new URLSearchParams({ term, entity: 'song', limit: '10' }).toString();
  const data = await fetchJson<ITunesResponse>(url, {}, 'iTunes catalog');
  return (data.results ?? []).flatMap((track) => track.trackId && track.trackName && track.artistName ? [mapITunesTrack(track)] : []);
}

export async function resolveMusicUrl(env: MusicProviderEnv, sourceUrl: string): Promise<MusicTrackResult> {
  const parsed = identifyMusicUrl(sourceUrl);
  if (!parsed) throw new MusicProviderError(400, 'This music link cannot be resolved yet. Enter the track details manually.');

  if (parsed.provider === 'Spotify') {
    const token = await getSpotifyToken(env);
    const data = await fetchJson<SpotifyTrack>(`https://api.spotify.com/v1/tracks/${encodeURIComponent(parsed.id)}`, { headers: { authorization: `Bearer ${token}` } }, 'Spotify');
    return mapSpotifyTrack(data);
  }

  if (parsed.provider === 'YouTube') {
    const key = requireCredential(env.YOUTUBE_API_KEY, 'YOUTUBE_API_KEY', 'YouTube');
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.search = new URLSearchParams({ part: 'snippet,contentDetails', id: parsed.id, key }).toString();
    const data = await fetchJson<YouTubeVideoResponse>(url, {}, 'YouTube');
    const video = data.items?.[0];
    if (!video?.snippet?.title) throw new MusicProviderError(404, 'No YouTube video was found for this link.');
    return {
      id: video.id,
      title: video.snippet.title,
      artist: video.snippet.channelTitle ?? '',
      album: '',
      artworkUrl: video.snippet.thumbnails?.high?.url ?? video.snippet.thumbnails?.medium?.url ?? video.snippet.thumbnails?.default?.url ?? '',
      durationMs: parseIsoDuration(video.contentDetails?.duration),
      platform: 'YouTube',
      sourceUrl: `https://music.youtube.com/watch?v=${video.id}`,
    };
  }

  if (parsed.provider === 'Deezer') {
    const data = await fetchJson<DeezerTrack>(`https://api.deezer.com/track/${encodeURIComponent(parsed.id)}`, {}, 'Deezer');
    return mapDeezerTrack(data);
  }

  const url = new URL('https://itunes.apple.com/lookup');
  url.search = new URLSearchParams({ id: parsed.id, entity: 'song' }).toString();
  url.searchParams.set('country', parsed.storefront);
  const data = await fetchJson<ITunesResponse>(url, {}, 'iTunes catalog');
  const song = data.results?.find((result) => result.trackId === Number(parsed.id) && result.trackName && result.artistName);
  if (!song?.trackName || !song.artistName || !song.trackId) throw new MusicProviderError(404, 'No matching song was found in the public music catalog.');
  return mapITunesTrack(song);
}

export function identifyMusicUrl(value: string): { provider: MusicProvider; id: string; storefront: string } | null {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:') return null;

  if (url.hostname === 'open.spotify.com') {
    const [, type, id] = url.pathname.split('/');
    return type === 'track' && id && /^[A-Za-z0-9]{22}$/.test(id) ? { provider: 'Spotify', id, storefront: 'us' } : null;
  }

  if (['youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'].includes(url.hostname)) {
    const id = url.hostname.endsWith('youtu.be') ? url.pathname.slice(1).split('/')[0] : url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed)\/([^/]+)/)?.[1];
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? { provider: 'YouTube', id, storefront: 'us' } : null;
  }

  if (url.hostname === 'deezer.com' || url.hostname === 'www.deezer.com') {
    const id = url.pathname.match(/^\/track\/(\d+)\/?$/)?.[1];
    return id ? { provider: 'Deezer', id, storefront: 'us' } : null;
  }

  if (url.hostname === 'music.apple.com' || url.hostname === 'geo.music.apple.com') {
    const segments = url.pathname.split('/').filter(Boolean);
    const storefront = /^[a-z]{2}$/i.test(segments[0] ?? '') ? segments[0].toLowerCase() : 'us';
    const id = url.searchParams.get('i') ?? (segments.includes('song') ? segments.at(-1) : null);
    return id && /^\d+$/.test(id) ? { provider: 'Apple Music', id, storefront } : null;
  }

  return null;
}

export function parseIsoDuration(value?: string): number | undefined {
  if (!value) return undefined;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) return undefined;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2] ?? 0);
  const seconds = Number(match[3] ?? 0);
  return (hours * 3600 + minutes * 60 + seconds) * 1000;
}

export async function enrichTrackMetadata(env: MusicProviderEnv, title: string, artist: string, sourceUrl?: string): Promise<MusicMetadataResult> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  if (!cleanTitle || !cleanArtist) throw new MusicProviderError(400, 'Enter both a track title and artist to find metadata.');

  const metadata: MusicMetadataResult = { sources: [], warnings: [] };
  const source = sourceUrl ? identifyMusicUrl(sourceUrl) : null;

  try {
    const url = new URL('https://itunes.apple.com/search');
    url.search = new URLSearchParams({ term: `${cleanArtist} ${cleanTitle}`, entity: 'song', limit: '10' }).toString();
    const data = await fetchJson<ITunesResponse>(url, {}, 'iTunes catalog');
    const match = data.results?.find((track) => track.trackName && track.artistName && tracksMatch(cleanTitle, cleanArtist, track.trackName, track.artistName));
    if (match) {
      metadata.album = match.collectionName || undefined;
      metadata.artworkUrl = match.artworkUrl100 || undefined;
      metadata.durationMs = match.trackTimeMillis;
      metadata.genre = match.primaryGenreName || undefined;
      metadata.explicit = match.trackExplicitness ? match.trackExplicitness !== 'notExplicit' : undefined;
      metadata.sources.push('iTunes catalog');
    } else {
      metadata.warnings.push('No exact match was found in the public iTunes catalog.');
    }
  } catch (error) {
    if (!(error instanceof MusicProviderError)) throw error;
    metadata.warnings.push(`iTunes catalog lookup failed: ${error.message}`);
  }

  if (source?.provider === 'Deezer') {
    try {
      const track = await fetchJson<DeezerTrack>(`https://api.deezer.com/track/${encodeURIComponent(source.id)}`, {}, 'Deezer');
      if (track.bpm && track.bpm > 0) metadata.bpm = Math.round(track.bpm);
      if (track.duration > 0) metadata.durationMs ??= track.duration * 1000;
      if (track.isrc) metadata.isrc = track.isrc;
      if (track.explicit_lyrics !== undefined) metadata.explicit ??= track.explicit_lyrics;
      if (track.album?.id) {
        const album = await fetchJson<DeezerAlbum>(`https://api.deezer.com/album/${track.album.id}`, {}, 'Deezer');
        metadata.genre ??= album.genres?.data?.map((genre) => genre.name).find(Boolean);
      }
      metadata.sources.push('Deezer');
    } catch (error) {
      if (!(error instanceof MusicProviderError)) throw error;
      metadata.warnings.push(`Deezer metadata lookup failed: ${error.message}`);
    }
  }

  if (env.SPOTIFY_CLIENT_ID?.trim() && env.SPOTIFY_CLIENT_SECRET?.trim()) {
    try {
      const token = await getSpotifyToken(env);
      let spotifyId = source?.provider === 'Spotify' ? source.id : undefined;
      if (!spotifyId) {
        const url = new URL('https://api.spotify.com/v1/search');
        url.search = new URLSearchParams({ q: `${cleanArtist} ${cleanTitle}`, type: 'track', limit: '10' }).toString();
        const data = await fetchJson<SpotifySearchResponse>(url, { headers: { authorization: `Bearer ${token}` } }, 'Spotify');
        spotifyId = (data.tracks?.items ?? []).find((track) => tracksMatch(cleanTitle, cleanArtist, track.name, track.artists.map((item) => item.name).join(', ')))?.id;
      }
      if (spotifyId) {
        const features = await fetchJson<SpotifyAudioFeatures>(`https://api.spotify.com/v1/audio-features/${encodeURIComponent(spotifyId)}`, { headers: { authorization: `Bearer ${token}` } }, 'Spotify audio features');
        if (features.tempo && features.tempo > 0) metadata.bpm ??= Math.round(features.tempo);
        if (features.key !== undefined && features.key >= 0 && features.key <= 11 && (features.mode === 0 || features.mode === 1)) metadata.musicalKey = toCamelotKey(features.key, features.mode);
        if (features.energy !== undefined) metadata.energy = Math.round(features.energy * 100);
        metadata.sources.push('Spotify audio features');
      } else {
        metadata.warnings.push('No exact Spotify match was found for audio analysis.');
      }
    } catch (error) {
      if (!(error instanceof MusicProviderError)) throw error;
      metadata.warnings.push(`Spotify audio analysis unavailable: ${error.message}`);
    }
  } else {
    metadata.warnings.push('Add Spotify credentials to enable automatic BPM, key, and energy analysis.');
  }

  if (metadata.bpm === undefined) metadata.warnings.push('BPM was not found automatically; you can enter it in the Music Library.');
  if (!metadata.musicalKey) metadata.warnings.push('Musical key was not found automatically; you can enter it in the Music Library.');
  metadata.sources = [...new Set(metadata.sources)];
  metadata.warnings = [...new Set(metadata.warnings)];
  return metadata;
}

function tracksMatch(title: string, artist: string, candidateTitle: string, candidateArtist: string): boolean {
  const normalizedTitle = normalizeForMatch(title);
  const normalizedArtist = normalizeForMatch(artist);
  const normalizedCandidateTitle = normalizeForMatch(candidateTitle);
  const normalizedCandidateArtist = normalizeForMatch(candidateArtist);
  const titleMatches = normalizedTitle === normalizedCandidateTitle
    || normalizedTitle.startsWith(`${normalizedCandidateTitle} `)
    || normalizedCandidateTitle.startsWith(`${normalizedTitle} `);
  const artistMatches = normalizedArtist === normalizedCandidateArtist
    || normalizedArtist.includes(normalizedCandidateArtist)
    || normalizedCandidateArtist.includes(normalizedArtist);
  return titleMatches && artistMatches;
}

function normalizeForMatch(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function toCamelotKey(key: number, mode: number): string {
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const major = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
  const minor = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];
  return `${mode === 1 ? major[key] : minor[key]} (${notes[key]} ${mode === 1 ? 'major' : 'minor'})`;
}

async function getSpotifyToken(env: MusicProviderEnv): Promise<string> {
  const clientId = requireCredential(env.SPOTIFY_CLIENT_ID, 'SPOTIFY_CLIENT_ID', 'Spotify');
  const clientSecret = requireCredential(env.SPOTIFY_CLIENT_SECRET, 'SPOTIFY_CLIENT_SECRET', 'Spotify');
  const credentials = btoa(`${clientId}:${clientSecret}`);
  const data = await fetchJson<SpotifyTokenResponse>('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { authorization: `Basic ${credentials}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  }, 'Spotify');
  return data.access_token;
}

function requireCredential(value: string | undefined, name: string, provider: MusicProvider): string {
  if (!value?.trim()) throw new MusicProviderError(503, `${provider} is not configured. Set ${name} in .dev.vars or as a Worker secret.`);
  return value.trim();
}

async function fetchJson<T>(input: URL | string, init: RequestInit, provider: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch {
    throw new MusicProviderError(502, `${provider} could not be reached. Try again later.`);
  }
  if (!response.ok) throw new MusicProviderError(502, `${provider} returned an error (${response.status}).`);
  try {
    return await response.json() as T;
  } catch {
    throw new MusicProviderError(502, `${provider} returned an invalid response.`);
  }
}

function mapSpotifyTrack(track: SpotifyTrack): MusicTrackResult {
  return {
    id: track.id,
    title: track.name,
    artist: track.artists.map((artist) => artist.name).join(', '),
    album: track.album.name,
    artworkUrl: track.album.images?.[0]?.url ?? '',
    durationMs: track.duration_ms,
    explicit: track.explicit,
    isrc: track.external_ids?.isrc,
    platform: 'Spotify',
    sourceUrl: track.external_urls.spotify,
  };
}

function mapDeezerTrack(track: DeezerTrack): MusicTrackResult {
  if (!track.title || !track.artist?.name || !track.link) throw new MusicProviderError(404, 'No Deezer track was found for this link.');
  return {
    id: String(track.id),
    title: track.title,
    artist: track.artist.name,
    album: track.album?.title ?? '',
    artworkUrl: track.album?.cover_medium ?? '',
    durationMs: track.duration > 0 ? track.duration * 1000 : undefined,
    bpm: track.bpm && track.bpm > 0 ? Math.round(track.bpm) : undefined,
    explicit: track.explicit_lyrics,
    isrc: track.isrc,
    platform: 'Deezer',
    sourceUrl: track.link,
  };
}

function mapITunesTrack(track: ITunesTrack): MusicTrackResult {
  if (!track.trackId || !track.trackName || !track.artistName) throw new MusicProviderError(404, 'No iTunes catalog song was found for this link.');
  return {
    id: String(track.trackId),
    title: track.trackName,
    artist: track.artistName,
    album: track.collectionName ?? '',
    artworkUrl: track.artworkUrl100 ?? '',
    durationMs: track.trackTimeMillis,
    genre: track.primaryGenreName,
    explicit: track.trackExplicitness ? track.trackExplicitness !== 'notExplicit' : undefined,
    platform: 'Apple Music',
    sourceUrl: track.trackViewUrl ?? `https://music.apple.com/us/song/${track.trackId}`,
  };
}
