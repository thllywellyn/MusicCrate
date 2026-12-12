export type View = 'overview' | 'collections' | 'library' | 'crates' | 'contributors' | 'analytics' | 'settings';
export type SubmissionStatus = 'pending' | 'approved' | 'rejected' | 'archived';
export type Platform = 'Spotify' | 'YouTube' | 'Apple Music' | 'SoundCloud' | 'Deezer' | 'TIDAL' | 'Manual';

export interface Track {
  id: string;
  submissionId?: string;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  duration: string;
  platform: Platform;
  sourceUrl: string;
  submittedBy: string;
  submittedAt: string;
  status: SubmissionStatus;
  genre: string;
  bpm?: number;
  musicalKey?: string;
  energy?: number;
  mood?: string;
  explicit?: boolean;
  isrc?: string;
  notes?: string;
  tags: string[];
}

export interface Collection {
  id: string;
  name: string;
  description: string;
  cover: string;
  eventDate: string;
  visibility: 'public' | 'unlisted';
  submissionStatus: 'open' | 'paused';
  slug: string;
  trackIds: string[];
}

export interface Crate {
  id: string;
  name: string;
  description: string;
  color: string;
  trackIds: string[];
  updatedAt: string;
}

export interface WorkspaceState {
  collections: Collection[];
  tracks: Track[];
  crates: Crate[];
}
