import { afterEach, describe, expect, it, vi } from 'vitest';
import { enrichTrackMetadata, identifyMusicUrl, parseIsoDuration, resolveMusicUrl, searchMusic } from '../worker/music';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('music providers', () => {
  it('recognises supported track links and rejects unknown hosts', () => {
    expect(identifyMusicUrl('https://open.spotify.com/track/1234567890123456789012')).toEqual({
      provider: 'Spotify',
      id: '1234567890123456789012',
      storefront: 'us',
    });
    expect(identifyMusicUrl('https://youtu.be/abcdefghijk')?.provider).toBe('YouTube');
    expect(identifyMusicUrl('https://www.deezer.com/track/123456')?.provider).toBe('Deezer');
    expect(identifyMusicUrl('https://music.apple.com/in/album/album/123?i=456')).toEqual({
      provider: 'Apple Music',
      id: '456',
      storefront: 'in',
    });
    expect(identifyMusicUrl('https://example.com/track/1234567890123456789012')).toBeNull();
    expect(identifyMusicUrl('http://open.spotify.com/track/1234567890123456789012')).toBeNull();
  });

  it('parses YouTube ISO durations', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3_723_000);
    expect(parseIsoDuration('PT3M35S')).toBe(215_000);
    expect(parseIsoDuration('invalid')).toBeUndefined();
  });

  it('reports missing provider configuration instead of returning fake search results', async () => {
    await expect(searchMusic({}, 'Spotify', 'test song')).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining('SPOTIFY_CLIENT_ID'),
    });
  });

  it('maps Spotify search results to the submission model', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'test-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        tracks: {
          items: [{
            id: 'track-id',
            name: 'Test Song',
            artists: [{ name: 'Test Artist' }],
            album: { name: 'Test Album', images: [{ url: 'https://art.example/cover.jpg' }] },
            duration_ms: 180000,
            external_urls: { spotify: 'https://open.spotify.com/track/track-id' },
          }],
        },
      }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchMusic({ SPOTIFY_CLIENT_ID: 'client', SPOTIFY_CLIENT_SECRET: 'secret' }, 'Spotify', 'Test Song');

    expect(results).toEqual([{
      id: 'track-id',
      title: 'Test Song',
      artist: 'Test Artist',
      album: 'Test Album',
      artworkUrl: 'https://art.example/cover.jpg',
      durationMs: 180000,
      platform: 'Spotify',
      sourceUrl: 'https://open.spotify.com/track/track-id',
    }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns selectable YouTube video links for a song search', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{
        id: { videoId: 'abcdefghijk' },
        snippet: { title: 'Test Song - Official Audio', channelTitle: 'Test Artist', thumbnails: { high: { url: 'https://art.example/youtube.jpg' } } },
      }],
    }), { status: 200 })));

    const results = await searchMusic({ YOUTUBE_API_KEY: 'test-key' }, 'YouTube', 'Test Artist Test Song');

    expect(results[0]).toMatchObject({
      title: 'Test Song - Official Audio',
      artist: 'Test Artist',
      platform: 'YouTube',
      sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk',
    });
  });

  it('searches the public iTunes catalog without Apple credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      resultCount: 1,
      results: [{
        trackId: 123,
        trackName: 'Apple Song',
        artistName: 'Apple Artist',
        collectionName: 'Apple Album',
        artworkUrl100: 'https://art.example/100x100bb.jpg',
        trackTimeMillis: 210000,
        trackViewUrl: 'https://music.apple.com/us/song/apple-song/123',
        primaryGenreName: 'Pop',
      }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchMusic({}, 'iTunes', 'Apple Song');

    expect(results[0]).toMatchObject({
      title: 'Apple Song',
      artist: 'Apple Artist',
      album: 'Apple Album',
      artworkUrl: 'https://art.example/100x100bb.jpg',
      durationMs: 210000,
      platform: 'Apple Music',
      genre: 'Pop',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('resolves Apple Music links through the public catalog without developer keys', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      resultCount: 1,
      results: [{
        trackId: 456,
        trackName: 'Apple Song',
        artistName: 'Apple Artist',
        collectionName: 'Apple Album',
        artworkUrl100: 'https://art.example/100x100bb.jpg',
        trackTimeMillis: 210000,
        trackViewUrl: 'https://music.apple.com/in/song/apple-song/456',
      }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await resolveMusicUrl({}, 'https://music.apple.com/in/album/album/123?i=456');

    expect(result).toMatchObject({ title: 'Apple Song', artist: 'Apple Artist', platform: 'Apple Music' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('country=in');
  });

  it('enriches public catalog metadata and reports unavailable BPM/key clearly', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      resultCount: 1,
      results: [{
        trackId: 123,
        trackName: 'Test Song',
        artistName: 'Test Artist',
        collectionName: 'Test Album',
        artworkUrl100: 'https://art.example/cover.jpg',
        trackTimeMillis: 180000,
        primaryGenreName: 'Rock',
        trackExplicitness: 'notExplicit',
      }],
    }), { status: 200 })));

    const result = await enrichTrackMetadata({}, 'Test Song', 'Test Artist');

    expect(result).toMatchObject({ album: 'Test Album', genre: 'Rock', durationMs: 180000, explicit: false, sources: ['iTunes catalog'] });
    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('BPM was not found'),
      expect.stringContaining('Musical key was not found'),
    ]));
  });

  it('adds BPM, musical key, and energy from Spotify audio features', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ resultCount: 1, results: [{ trackId: 1, trackName: 'Test Song', artistName: 'Test Artist' }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'test-token', token_type: 'Bearer', expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ tracks: { items: [{ id: 'spotify-id', name: 'Test Song', artists: [{ name: 'Test Artist' }], album: { name: 'Test Album' }, duration_ms: 180000, external_urls: { spotify: 'https://open.spotify.com/track/spotify-id' } }] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ tempo: 124.6, key: 9, mode: 0, energy: 0.75 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await enrichTrackMetadata({ SPOTIFY_CLIENT_ID: 'client', SPOTIFY_CLIENT_SECRET: 'secret' }, 'Test Song', 'Test Artist');

    expect(result).toMatchObject({ bpm: 125, musicalKey: '8A (A minor)', energy: 75 });
    expect(result.warnings).not.toEqual(expect.arrayContaining([expect.stringContaining('BPM was not found')]));
  });

  it('resolves a YouTube link into track metadata', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      items: [{
        id: 'abcdefghijk',
        snippet: { title: 'Test Video', channelTitle: 'Test Channel', thumbnails: { high: { url: 'https://art.example/youtube.jpg' } } },
        contentDetails: { duration: 'PT3M35S' },
      }],
    }), { status: 200 })));

    const result = await resolveMusicUrl({ YOUTUBE_API_KEY: 'test-key' }, 'https://www.youtube.com/watch?v=abcdefghijk');

    expect(result).toMatchObject({
      title: 'Test Video',
      artist: 'Test Channel',
      artworkUrl: 'https://art.example/youtube.jpg',
      durationMs: 215000,
      platform: 'YouTube',
      sourceUrl: 'https://music.youtube.com/watch?v=abcdefghijk',
    });
  });
});
