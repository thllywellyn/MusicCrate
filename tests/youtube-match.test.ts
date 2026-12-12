import { describe, expect, it } from 'vitest';
import { findBestYouTubeMatch } from '../src/lib/youtube-match';
import type { ApiMusicTrack } from '../src/lib/api';

const candidate = (id: string, title: string, artist: string): ApiMusicTrack => ({
  id,
  title,
  artist,
  album: '',
  artworkUrl: '',
  platform: 'YouTube',
  sourceUrl: `https://music.youtube.com/watch?v=${id}`,
});

describe('YouTube Music matching', () => {
  it('prefers title and artist matches among search results', () => {
    const unrelated = candidate('wrong', 'Night Drive', 'Other Artist');
    const right = candidate('right', 'Night Lights (Official Audio)', 'Example Artist - Topic');

    expect(findBestYouTubeMatch('Night Lights', 'Example Artist', [unrelated, right])).toBe(right);
  });

  it('does not automatically choose a result when the artist does not match', () => {
    expect(findBestYouTubeMatch('Night Lights', 'Example Artist', [
      candidate('wrong', 'Night Lights (Official Audio)', 'Other Artist'),
    ])).toBeUndefined();
  });
});
