import type { Track } from '../types';

export function tracksToCsv(tracks: Track[]): string {
  const header = ['Title', 'Artist', 'Album', 'Genre', 'BPM', 'Key', 'Platform', 'Source URL', 'Submitted By', 'Status'];
  const rows = tracks.map((track) => [track.title, track.artist, track.album, track.genre, track.bpm ?? '', track.musicalKey ?? '', track.platform, track.sourceUrl, track.submittedBy, track.status]);
  return [header, ...rows].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
}

export function tracksToM3u(tracks: Track[]): string {
  return ['#EXTM3U', ...tracks.flatMap((track) => {
    const details = [
      track.genre ? `Genre: ${track.genre}` : '',
      track.bpm === undefined ? '' : `BPM: ${track.bpm}`,
      track.musicalKey ? `Key: ${track.musicalKey}` : '',
    ].filter(Boolean);
    const title = `${track.artist} - ${track.title}${details.length ? ` | ${details.join(' | ')}` : ''}`.replace(/[\r\n]/g, ' ');
    return [`#EXTINF:-1,${title}`, track.sourceUrl];
  })].join('\n');
}

export function downloadText(filename: string, content: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
