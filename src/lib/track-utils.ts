export function normaliseTrackPart(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function trackFingerprint(title: string, artist: string): string {
  return `${normaliseTrackPart(title)}::${normaliseTrackPart(artist)}`;
}

export function isPotentialDuplicate(a: { title: string; artist: string }, b: { title: string; artist: string }): boolean {
  return trackFingerprint(a.title, a.artist) === trackFingerprint(b.title, b.artist);
}

export function makeSlug(name: string): string {
  return normaliseTrackPart(name).replace(/\s+/g, '-').slice(0, 48) || 'new-collection';
}
