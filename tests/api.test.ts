import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('workspace API state', () => {
  it('saves a selected YouTube link against its track', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' })));
    vi.stubGlobal('fetch', fetchMock);

    await api.setTrackYouTubeSource('track-1', 'https://music.youtube.com/watch?v=abcdefghijk');

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/tracks/track-1/youtube'),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk' }) }),
    );
  });

  it('lists tracks by collection while keeping shared tracks unique in the library', async () => {
    const sharedSubmission = {
      id: 'submission-shared',
      status: 'pending',
      createdAt: '2026-01-01T00:00:00.000Z',
      trackId: 'track-shared',
      title: 'Shared Song',
      artist: 'Shared Artist',
      album: '',
    };
    const responses: Record<string, unknown> = {
      '/api/v1/collections': {
        collections: [
          { id: 'collection-a', name: 'Collection A', description: '', visibility: 'public', submissionStatus: 'open', slug: 'collection-a' },
          { id: 'collection-b', name: 'Collection B', description: '', visibility: 'public', submissionStatus: 'open', slug: 'collection-b' },
        ],
      },
      '/api/v1/collections/collection-a/submissions': {
        submissions: [
          sharedSubmission,
          { ...sharedSubmission, id: 'submission-unique-a', trackId: 'track-unique-a', title: 'Unique A' },
        ],
      },
      '/api/v1/collections/collection-b/submissions': {
        submissions: [
          { ...sharedSubmission, id: 'submission-shared-b', contributorName: 'Another contributor' },
          { ...sharedSubmission, id: 'submission-unique-b', trackId: 'track-unique-b', title: 'Unique B' },
        ],
      },
      '/api/v1/crates': { crates: [] },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      return new Response(JSON.stringify(responses[path]));
    }));

    const state = await api.loadState();

    expect(state.collections.map((collection) => collection.trackIds)).toEqual([
      ['track-shared', 'track-unique-a'],
      ['track-shared', 'track-unique-b'],
    ]);
    expect(state.tracks.map((track) => track.id)).toEqual(['track-shared', 'track-unique-a', 'track-unique-b']);
    expect(state.tracks.every((track) => track.status === 'approved')).toBe(true);
  });
});
