import type { Collection, Crate, Platform, SubmissionStatus, Track, WorkspaceState } from '../types';

const apiRoot = `${(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')}/api/v1`;

export interface ApiUser { id: string; email: string; displayName: string }
export interface ApiSubmission { id: string; status: SubmissionStatus; message?: string; createdAt: string; trackId: string; title: string; artist: string; album: string; artworkUrl?: string; durationMs?: number; genre?: string; bpm?: number; musicalKey?: string; energy?: number; explicit?: boolean; isrc?: string; platform?: string; sourceUrl?: string; contributorName?: string }
export interface ApiMusicTrack { id: string; title: string; artist: string; album: string; artworkUrl: string; durationMs?: number; genre?: string; bpm?: number; musicalKey?: string; energy?: number; explicit?: boolean; isrc?: string; platform: Platform; sourceUrl: string }
export interface ApiMusicMetadata { album?: string; artworkUrl?: string; durationMs?: number; genre?: string; bpm?: number; musicalKey?: string; energy?: number; explicit?: boolean; isrc?: string; sources: string[]; warnings: string[] }
export interface ApiCollection { id: string; name: string; description: string; coverUrl?: string | null; eventDate?: string | null; visibility: Collection['visibility']; submissionStatus: Collection['submissionStatus']; slug: string }
export interface ApiCrate { id: string; name: string; description: string; trackIds: string[]; updatedAt?: string }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiRoot}${path}`, { credentials: 'include', ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const text = await response.text();
  let payload: unknown = null;
  try { payload = text ? JSON.parse(text) : null; } catch { /* A Vite HTML fallback means the API is not connected. */ }
  if (!response.ok) throw new ApiError(response.status, typeof payload === 'object' && payload && 'error' in payload ? String(payload.error) : `Request failed (${response.status})`);
  return payload as T;
}

export const api = {
  async health() { try { const result = await request<{ ok: boolean; service?: string }>('/health'); return result.ok === true && result.service === 'musiccrate-api'; } catch { return false; } },
  async me() { try { return (await request<{ user: ApiUser }>('/auth/me')).user; } catch { return null; } },
  async login(email: string, password: string) { return (await request<{ user: ApiUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })).user; },
  async register(email: string, password: string, displayName: string) { return (await request<{ user: ApiUser }>('/auth/register', { method: 'POST', body: JSON.stringify({ email, password, displayName }) })).user; },
  async logout() { await request('/auth/logout', { method: 'POST' }); },
  async collections() { return (await request<{ collections: ApiCollection[] }>('/collections')).collections; },
  async createCollection(input: Pick<Collection, 'name' | 'description' | 'eventDate' | 'visibility'>) { return (await request<{ collection: ApiCollection }>('/collections', { method: 'POST', body: JSON.stringify(input) })).collection; },
  async deleteCollection(collectionId: string) { return request<{ ok: boolean }>(`/collections/${encodeURIComponent(collectionId)}`, { method: 'DELETE' }); },
  async createCrateFromCollection(collectionId: string, input: { name: string; description: string }) { return (await request<{ crate: ApiCrate }>(`/collections/${encodeURIComponent(collectionId)}/crates`, { method: 'POST', body: JSON.stringify(input) })).crate; },
  async publicCollection(slug: string) { return (await request<{ collection: ApiCollection }>(`/public/${encodeURIComponent(slug)}`)).collection; },
  async searchMusic(query: string, provider: 'Spotify' | 'YouTube' | 'iTunes') { return (await request<{ results: ApiMusicTrack[] }>('/music/search', { method: 'POST', body: JSON.stringify({ query, provider }) })).results; },
  async resolveMusicUrl(sourceUrl: string) { return (await request<{ track: ApiMusicTrack }>('/music/resolve', { method: 'POST', body: JSON.stringify({ sourceUrl }) })).track; },
  async enrichMusicMetadata(title: string, artist: string, sourceUrl?: string) { return (await request<{ metadata: ApiMusicMetadata }>('/music/metadata', { method: 'POST', body: JSON.stringify({ title, artist, sourceUrl }) })).metadata; },
  async submit(slug: string, input: { title: string; artist: string; album: string; artworkUrl?: string; durationMs?: number; genre?: string; bpm?: number; musicalKey?: string; energy?: number; explicit?: boolean; isrc?: string; sourceUrl: string; platform: Platform; contributorName: string; message: string }) { return request<{ ok: boolean; submissionId: string }>(`/public/${encodeURIComponent(slug)}/submit`, { method: 'POST', body: JSON.stringify(input) }); },
  async submissions(collectionId: string) { return (await request<{ submissions: ApiSubmission[] }>(`/collections/${collectionId}/submissions`)).submissions; },
  async updateSubmission(submissionId: string, input: { status?: SubmissionStatus; genre?: string; bpm?: number; musicalKey?: string; notes?: string }) { return request<{ ok: boolean }>(`/submissions/${submissionId}`, { method: 'PATCH', body: JSON.stringify(input) }); },
  async updateTrackMetadata(trackId: string, input: { genre: string | null; bpm: number | null; musicalKey: string | null }) { return request<{ ok: boolean }>(`/tracks/${encodeURIComponent(trackId)}`, { method: 'PATCH', body: JSON.stringify(input) }); },
  async setTrackYouTubeSource(trackId: string, sourceUrl: string) { return request<{ ok: boolean; sourceUrl: string }>(`/tracks/${encodeURIComponent(trackId)}/youtube`, { method: 'POST', body: JSON.stringify({ sourceUrl }) }); },
  async crates() { return (await request<{ crates: ApiCrate[] }>('/crates')).crates; },
  async createCrate(input: { name: string; description: string }) { return (await request<{ crate: ApiCrate }>('/crates', { method: 'POST', body: JSON.stringify(input) })).crate; },
  async deleteCrate(crateId: string) { return request<{ ok: boolean }>(`/crates/${encodeURIComponent(crateId)}`, { method: 'DELETE' }); },
  async addCrateTrack(crateId: string, trackId: string, position = 0) { return request(`/crates/${crateId}/tracks`, { method: 'POST', body: JSON.stringify({ trackId, position }) }); },
  async removeCrateTrack(crateId: string, trackId: string) { return request(`/crates/${crateId}/tracks/${trackId}`, { method: 'DELETE' }); },
  async loadState(): Promise<WorkspaceState> {
    const collections = await this.collections();
    const submissionsByCollection = await Promise.all(collections.map(async (collection) => [collection.id, await this.submissions(collection.id)] as const));
    const allSubmissions = submissionsByCollection.flatMap(([collectionId, submissions]) => submissions.map((submission) => ({ collectionId, submission })));
    const trackMap = new Map<string, Track>();
    for (const { submission } of allSubmissions) {
      const existing = trackMap.get(submission.trackId);
      if (!existing) trackMap.set(submission.trackId, { id: submission.trackId, submissionId: submission.id, title: submission.title, artist: submission.artist, album: submission.album, artwork: submission.artworkUrl || '', duration: formatDuration(submission.durationMs), platform: toPlatform(submission.platform), sourceUrl: submission.sourceUrl || '', submittedBy: submission.contributorName || 'Anonymous', submittedAt: submission.createdAt, status: 'approved', genre: submission.genre || '', bpm: submission.bpm, musicalKey: submission.musicalKey, energy: submission.energy, explicit: submission.explicit, isrc: submission.isrc, notes: submission.message, tags: [] });
      else if (submission.createdAt > existing.submittedAt) {
        existing.submissionId = submission.id;
        existing.submittedAt = submission.createdAt;
      }
    }
    const crates = await this.crates();
    const mappedCollections: Collection[] = collections.map((collection) => ({ id: collection.id, name: collection.name, description: collection.description, cover: collection.coverUrl || '', eventDate: collection.eventDate || '', visibility: collection.visibility, submissionStatus: collection.submissionStatus, slug: collection.slug, trackIds: [...new Set(allSubmissions.filter(({ collectionId }) => collectionId === collection.id).map(({ submission }) => submission.trackId))] }));
    return { collections: mappedCollections, tracks: [...trackMap.values()], crates: crates.map((crate) => ({ id: crate.id, name: crate.name, description: crate.description, color: '#e5ff65', trackIds: crate.trackIds || [], updatedAt: crate.updatedAt || new Date().toISOString() })) };
  },
};

function formatDuration(durationMs?: number) { if (!durationMs) return '—'; const seconds = Math.round(durationMs / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
function toPlatform(value?: string): Platform { return value && ['Spotify', 'YouTube', 'Apple Music', 'SoundCloud', 'Deezer', 'TIDAL', 'Manual'].includes(value) ? value as Platform : 'Manual'; }
