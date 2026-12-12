import { describe, expect, it } from 'vitest';
import { tracksToCsv, tracksToM3u } from '../src/lib/export';
import type { Track } from '../src/types';

const track: Track = {
  id: 'track-1',
  title: 'Night Song',
  artist: 'Test Artist',
  album: 'Test Album',
  artwork: '',
  duration: '3:00',
  platform: 'Spotify',
  sourceUrl: 'https://open.spotify.com/track/123',
  submittedBy: 'DJ',
  submittedAt: '2026-01-01T00:00:00.000Z',
  status: 'approved',
  genre: 'House',
  bpm: 124,
  musicalKey: '8A (A minor)',
  tags: [],
};

describe('crate exports', () => {
  it('includes genre, BPM and key in CSV exports', () => {
    expect(tracksToCsv([track])).toContain('"Night Song","Test Artist","Test Album","House","124","8A (A minor)"');
  });

  it('includes genre, BPM and key in M3U track details', () => {
    expect(tracksToM3u([track])).toContain('#EXTINF:-1,Test Artist - Night Song | Genre: House | BPM: 124 | Key: 8A (A minor)');
  });

  it('does not add empty metadata labels to M3U exports', () => {
    expect(tracksToM3u([{ ...track, genre: '', bpm: undefined, musicalKey: undefined }])).toContain('#EXTINF:-1,Test Artist - Night Song\n');
    expect(tracksToM3u([{ ...track, genre: '', bpm: undefined, musicalKey: undefined }])).not.toContain('BPM:');
  });
});
