import type { ApiMusicTrack } from './api';

export function findBestYouTubeMatch(title: string, artist: string, candidates: ApiMusicTrack[]): ApiMusicTrack | undefined {
  const expectedTitle = normalizeYouTubeText(title);
  const expectedArtist = normalizeYouTubeText(artist.split(/\s+(?:feat(?:uring)?|ft)\.?\s+/i)[0]);
  if (!expectedTitle || !expectedArtist) return undefined;

  return candidates
    .map((candidate, index) => {
      const candidateTitle = normalizeYouTubeText(candidate.title);
      const candidateArtist = normalizeYouTubeText(candidate.artist);
      const titleScore = !candidateTitle ? 0 : candidateTitle === expectedTitle ? 3
        : candidateTitle.includes(expectedTitle) || expectedTitle.includes(candidateTitle) ? 2 : 0;
      const artistScore = !candidateArtist ? 0 : candidateArtist === expectedArtist ? 3
        : candidateArtist.includes(expectedArtist) || expectedArtist.includes(candidateArtist) ? 2 : 0;
      return { candidate, index, score: titleScore && artistScore ? titleScore + artistScore : 0 };
    })
    .filter((match) => match.score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)[0]?.candidate;
}

function normalizeYouTubeText(value: string): string {
  return value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(?:official|audio|video|music|lyrics?|visualizer|topic|vevo|hd|4k)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
