import { describe, expect, it } from 'vitest';
import { isPotentialDuplicate, makeSlug, normaliseTrackPart, trackFingerprint } from '../src/lib/track-utils';

describe('track utilities', () => {
  it('normalises punctuation, accents and remix suffixes', () => {
    expect(normaliseTrackPart('RÜFÜS DU SOL (Club Mix)')).toBe('rufus du sol');
  });

  it('matches likely duplicates across provider submissions', () => {
    expect(isPotentialDuplicate({ title: 'Midnight City', artist: 'M83' }, { title: 'Midnight City [Official Video]', artist: 'M83' })).toBe(true);
    expect(trackFingerprint('One More Time', 'Daft Punk')).toBe('one more time::daft punk');
  });

  it('creates URL-safe collection slugs', () => {
    expect(makeSlug('College Fest 2027!')).toBe('college-fest-2027');
  });
});
