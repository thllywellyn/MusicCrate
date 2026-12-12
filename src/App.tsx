import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import QRCode from 'qrcode';
import {
  ArrowUpRight, BarChart3, Check, ChevronRight,
  CircleCheck, Clock3, CloudDownload, Copy, Download, ExternalLink, Github,
  FileDown, FolderOpen, Heart, LayoutDashboard, Library, Link2, ListMusic,
  Menu, Music2, Plus, QrCode, Search, Settings,
  Trash2, Users, X, XCircle, Youtube, type LucideIcon,
} from 'lucide-react';
import type { Collection, Crate, Track, View, WorkspaceState } from './types';
import { loadState } from './lib/local-store';
import { downloadText, tracksToCsv, tracksToM3u } from './lib/export';
import { api, type ApiMusicMetadata, type ApiMusicTrack, type ApiUser } from './lib/api';
import { platformColors } from './lib/platforms';
import { findBestYouTubeMatch } from './lib/youtube-match';

const navItems: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'collections', label: 'Collections', icon: FolderOpen },
  { id: 'library', label: 'Music Library', icon: Library },
  { id: 'crates', label: 'DJ Crates', icon: ListMusic },
  { id: 'contributors', label: 'Contributors', icon: Users },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

const adminRoutes: Record<string, View> = {
  '/overview': 'overview',
  '/collections': 'collections',
  '/library': 'library',
  '/crates': 'crates',
  '/contributors': 'contributors',
  '/analytics': 'analytics',
  '/settings': 'settings',
};

function App() {
  const path = window.location.pathname;
  if (path.startsWith('/c/')) return <PublicCollectionPage slug={path.slice(3).split('/')[0]} />;
  if (adminRoutes[path]) return <AdminApp initialView={adminRoutes[path]} />;
  const hashView = window.location.hash.slice(1);
  if (adminRoutes[`/${hashView}`]) return <AdminApp initialView={adminRoutes[`/${hashView}`]} />;
  return <LandingPage />;
}

function LandingPage() {
  return <div className="landing-shell">
    <header className="landing-header">
      <a className="landing-brand" href="/" aria-label="MusicCrate home"><img className="brand-logo" src="/favicon.svg" alt="" /><span>MusicCrate</span></a>
      <a className="github-link" href="https://github.com/thllywellyn/MusicCrate" target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub"><Github size={24} /></a>
    </header>
    <main className="landing-main">
      <div className="landing-copy">
        <span className="landing-eyebrow">Your music, in one place</span>
        <h1>Collect music.<br />Build your crate.</h1>
        <p>Gather tracks, organize collections, and get your next set ready.</p>
        <a className="button button-primary" href="/overview">Open MusicCrate <ArrowUpRight size={19} /></a>
      </div>
      <div className="landing-mark" aria-hidden="true"><img src="/favicon.svg" alt="" /></div>
    </main>
    <footer className="landing-footer"><span>MusicCrate</span><span>by Llywellyn Labs</span></footer>
  </div>;
}

function AdminApp({ initialView = 'overview' }: { initialView?: View }) {
  const [state, setState] = useState<WorkspaceState>(() => loadState());
  const [activeView, setActiveView] = useState<View>(initialView);
  const [apiAvailable, setApiAvailable] = useState(false);
  const [apiUser, setApiUser] = useState<ApiUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false);
  const [createCrateOpen, setCreateCrateOpen] = useState(false);
  const [qrCollection, setQrCollection] = useState<Collection | null>(null);
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const available = await api.health();
      if (!mounted) return;
      setApiAvailable(available);
      if (!available) return;
      const user = await api.me();
      if (!mounted || !user) return;
      try {
        const remoteState = await api.loadState();
        if (mounted) { setApiUser(user); setState(remoteState); }
      } catch { if (mounted) setToast('Could not load workspace data. Refresh to try again.'); }
    })();
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const navigate = (view: View) => {
    setActiveView(view);
    window.history.pushState({}, '', `/${view}`);
    setMobileNav(false);
  };

  const createCollection = async (values: { name: string; description: string; eventDate: string; visibility: Collection['visibility'] }) => {
    if (!apiUser) {
      setCreateCollectionOpen(false);
      setAuthOpen(true);
      setToast('Sign in or create an account to save a collection.');
      return;
    }
    try { await api.createCollection(values); setState(await api.loadState()); setCreateCollectionOpen(false); setToast('Collection created. Share the link with your crowd.'); } catch { setToast('Could not save this collection. Try again.'); }
  };
  const createCrate = async (values: { name: string; description: string }) => {
    if (!apiUser) {
      setCreateCrateOpen(false);
      setAuthOpen(true);
      setToast('Sign in or create an account to save a crate.');
      return;
    }
    try { await api.createCrate(values); setState(await api.loadState()); setCreateCrateOpen(false); setToast('New crate created. YouTube Music matching will run automatically as you add tracks.'); } catch { setToast('Could not save this crate. Try again.'); }
  };
  const deleteCrate = async (crate: Crate) => {
    if (!apiUser) {
      setAuthOpen(true);
      setToast('Sign in or create an account to delete a crate.');
      return;
    }
    const confirmed = window.confirm(`Delete "${crate.name}"? Its track list will be removed, but the tracks will stay in your library.`);
    if (!confirmed) return;
    try {
      await api.deleteCrate(crate.id);
      setState(await api.loadState());
      setToast(`Deleted crate "${crate.name}". The tracks remain in your library.`);
    } catch { setToast('Could not delete this crate. Try again.'); }
  };
  const toggleCrateTrack = async (crateId: string, trackId: string) => {
    const crate = state.crates.find((item) => item.id === crateId);
    const adding = crate ? !crate.trackIds.includes(trackId) : true;
    if (!apiUser || !crate) return;
    try {
      if (adding) {
        await api.addCrateTrack(crateId, trackId, crate.trackIds.length);
        const track = state.tracks.find((item) => item.id === trackId);
        if (track) {
          setToast('Track added. Finding its YouTube Music link…');
          const result = await autoLinkYouTubeTracks([trackId]);
          setToast(formatYouTubeAutoLinkMessage(result, 1));
        }
      } else {
        await api.removeCrateTrack(crateId, trackId);
      }
      setState(await api.loadState());
    } catch { setToast('Could not update this crate. Try again.'); }
  };
  const saveTrackMetadata = async (trackId: string, input: { genre: string | null; bpm: number | null; musicalKey: string | null }) => {
    if (!apiUser) {
      setAuthOpen(true);
      setToast('Sign in to edit library metadata.');
      return false;
    }
    try {
      await api.updateTrackMetadata(trackId, input);
      setState(await api.loadState());
      setToast('Track metadata saved.');
      return true;
    } catch {
      setToast('Could not save track metadata. Try again.');
      return false;
    }
  };
  const saveTrackYouTubeSource = async (trackId: string, sourceUrl: string) => {
    if (!apiUser) {
      setAuthOpen(true);
      setToast('Sign in to save a YouTube link to your library.');
      return false;
    }
    try {
      await api.setTrackYouTubeSource(trackId, sourceUrl);
      setState(await api.loadState());
      setToast('YouTube Music link saved. Crate exports will use it.');
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not save this YouTube link.');
      return false;
    }
  };
  const autoLinkYouTubeTracks = async (trackIds: string[]) => {
    let linked = 0;
    let unmatched = 0;
    let alreadyLinked = 0;
    let error = '';
    for (const trackId of trackIds) {
      const track = state.tracks.find((item) => item.id === trackId);
      if (!track) continue;
      if (isYouTubeMusicUrl(track.sourceUrl)) {
        alreadyLinked++;
        continue;
      }
      try {
        const results = await api.searchMusic(`${track.artist} ${track.title}`, 'YouTube');
        const match = findBestYouTubeMatch(track.title, track.artist, results);
        if (!match) {
          unmatched++;
          continue;
        }
        await api.setTrackYouTubeSource(track.id, match.sourceUrl);
        linked++;
      } catch (linkError) {
        error = linkError instanceof Error ? linkError.message : 'YouTube Music lookup failed.';
        break;
      }
    }
    return { linked, unmatched, alreadyLinked, error };
  };
  const createCrateFromCollection = async (collection: Collection) => {
    if (!apiUser) {
      setAuthOpen(true);
      setToast('Sign in or create an account to save a crate.');
      return;
    }
    if (!collection.trackIds.length) return;
    try {
      const name = `${collection.name} crate`.slice(0, 100);
      const crate = await api.createCrateFromCollection(collection.id, { name, description: `Tracks from ${collection.name}`.slice(0, 500) });
      setToast('Crate created. Finding YouTube Music links for its tracks…');
      const result = await autoLinkYouTubeTracks(crate.trackIds);
      setState(await api.loadState());
      setToast(`Created a crate with ${crate.trackIds.length} ${crate.trackIds.length === 1 ? 'track' : 'tracks'}. ${formatYouTubeAutoLinkMessage(result, crate.trackIds.length)}`);
    } catch { setToast('Could not create a crate from this collection. Try again.'); }
  };
  const deleteCollection = async (collection: Collection) => {
    const confirmed = window.confirm(`Delete "${collection.name}" and its requests? Tracks used by another collection will stay in your library.`);
    if (!confirmed) return;
    try {
      await api.deleteCollection(collection.id);
      setState(await api.loadState());
      if (selectedCollection?.id === collection.id) setSelectedCollection(null);
      setToast('Collection deleted. Tracks used elsewhere were kept.');
    } catch { setToast('Could not delete this collection. Try again.'); }
  };
  const authenticate = async (mode: 'login' | 'register', values: { email: string; password: string; displayName: string }) => {
    const user = mode === 'login' ? await api.login(values.email, values.password) : await api.register(values.email, values.password, values.displayName);
    setApiUser(user); setState(await api.loadState()); setAuthOpen(false); setToast(`Connected as ${user.displayName}.`);
  };
  const logout = async () => { await api.logout(); setApiUser(null); setState({ collections: [], tracks: [], crates: [] }); setToast('Signed out of the cloud workspace.'); };
  const copyLink = async (collection: Collection) => {
    const url = `${window.location.origin}/c/${collection.slug}`;
    try { await navigator.clipboard.writeText(url); } catch { /* clipboard permission is optional */ }
    setToast('Public collection link copied.');
  };

  return (
    <div className="app-shell">
      <Sidebar activeView={activeView} navigate={navigate} mobileNav={mobileNav} closeMobile={() => setMobileNav(false)} apiAvailable={apiAvailable} apiUser={apiUser} />
      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{navItems.find((item) => item.id === activeView)?.label ?? 'Overview'}</strong></div>
          <div className="topbar-actions">
            <button className="live-pill live-pill-button" onClick={() => setAuthOpen(true)} type="button"><span className={apiAvailable ? 'live-dot' : 'status-dot'} /> {apiUser ? apiUser.displayName : apiAvailable ? 'Connect workspace' : 'API unavailable'}</button>
            {apiUser && <><div className="user-avatar">{apiUser.displayName.slice(0, 2).toUpperCase()}</div><div className="user-meta"><strong>{apiUser.displayName}</strong><span>Workspace administrator</span></div></>}
          </div>
        </header>
        <div className="page-wrap">
          {activeView === 'overview' && <Overview state={state} navigate={navigate} onCreateCollection={() => setCreateCollectionOpen(true)} onCopy={copyLink} />}
          {activeView === 'collections' && <CollectionsView state={state} onCreate={() => setCreateCollectionOpen(true)} onCopy={copyLink} onQr={setQrCollection} onViewTracks={setSelectedCollection} onDelete={deleteCollection} />}
          {activeView === 'library' && <LibraryView state={state} onSaveMetadata={saveTrackMetadata} onSaveYouTubeSource={saveTrackYouTubeSource} />}
          {activeView === 'crates' && <CratesView state={state} onCreate={() => setCreateCrateOpen(true)} onDelete={deleteCrate} onToggle={toggleCrateTrack} navigate={navigate} />}
          {activeView === 'contributors' && <ContributorsView state={state} />}
          {activeView === 'analytics' && <AnalyticsView state={state} />}
          {activeView === 'settings' && <SettingsView state={state} apiAvailable={apiAvailable} apiUser={apiUser} onConnect={() => setAuthOpen(true)} />}
        </div>
        <footer className="app-footer"><span>MusicCrate</span><span>Built by Llywellyn Labs</span><a href="https://github.com/thllywellyn/MusicCrate" target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub"><Github size={20} /></a></footer>
      </main>
      {createCollectionOpen && <CreateCollectionModal onClose={() => setCreateCollectionOpen(false)} onSubmit={createCollection} />}
      {createCrateOpen && <CreateCrateModal onClose={() => setCreateCrateOpen(false)} onSubmit={createCrate} />}
      {qrCollection && <QrModal collection={qrCollection} onClose={() => setQrCollection(null)} />}
      {selectedCollection && <CollectionTracksModal collection={selectedCollection} tracks={state.tracks.filter((track) => selectedCollection.trackIds.includes(track.id))} crates={state.crates} onClose={() => setSelectedCollection(null)} onAddToCrate={toggleCrateTrack} onCreateCrate={createCrateFromCollection} />}
      {authOpen && <AuthModal apiAvailable={apiAvailable} apiUser={apiUser} onClose={() => setAuthOpen(false)} onSubmit={authenticate} onLogout={logout} />}
      {toast && <div className="toast"><CircleCheck size={17} />{toast}</div>}
    </div>
  );
}

function Sidebar({ activeView, navigate, mobileNav, closeMobile, apiAvailable, apiUser }: { activeView: View; navigate: (view: View) => void; mobileNav: boolean; closeMobile: () => void; apiAvailable: boolean; apiUser: ApiUser | null }) {
  return <>
    {mobileNav && <button className="mobile-backdrop" onClick={closeMobile} aria-label="Close navigation" />}
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="brand-lockup"><div className="brand-mark"><img src="/favicon.svg" alt="" /></div><div><div className="brand-name">MusicCrate</div><div className="brand-byline">by Llywellyn Labs</div></div><button className="icon-button sidebar-close" onClick={closeMobile} aria-label="Close navigation"><X size={18} /></button></div>
      <div className="workspace-switcher"><div className="workspace-art"><Music2 size={16} /></div><div><span>Current workspace</span><strong>{apiUser?.displayName ?? 'Local workspace'}</strong></div></div>
      <div className="nav-label">Workspace</div>
      <nav>{navItems.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${activeView === id ? 'active' : ''}`} onClick={() => navigate(id)}><Icon size={17} /><span>{label}</span></button>)}</nav>
      <div className="sidebar-spacer" />
      <nav><button className={`nav-item ${activeView === 'settings' ? 'active' : ''}`} onClick={() => navigate('settings')}><Settings size={17} /><span>Settings</span></button></nav>
      {!apiUser && <div className="sidebar-help"><div className="help-icon"><CircleCheck size={16} /></div><div><strong>{apiAvailable ? 'Connect your workspace' : 'API unavailable'}</strong><span>{apiAvailable ? 'Sign in to save collections and crates.' : 'Run npm run dev to start the local app and API.'}</span></div></div>}
      <div className="sidebar-footer"><span className={apiAvailable ? 'status-dot' : 'status-dot offline'} /> {apiAvailable ? 'Local API connected' : 'Local API disconnected'}</div>
    </aside>
  </>;
}

function Overview({ state, navigate, onCreateCollection, onCopy }: { state: WorkspaceState; navigate: (view: View) => void; onCreateCollection: () => void; onCopy: (collection: Collection) => void }) {
  const artistCounts = state.tracks.reduce<Record<string, number>>((counts, track) => {
    counts[track.artist] = (counts[track.artist] ?? 0) + 1;
    return counts;
  }, {});
  const topArtists = Object.entries(artistCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const stats = [
    { label: 'Collections', value: state.collections.length, icon: FolderOpen, tone: 'lime' },
    { label: 'Tracks in library', value: state.tracks.length, icon: Library, tone: 'purple' },
    { label: 'DJ crates', value: state.crates.length, icon: ListMusic, tone: 'blue' },
    { label: 'Contributors', value: new Set(state.tracks.map((track) => track.submittedBy)).size, icon: Users, tone: 'orange' },
  ];
  return <>
    <PageHeader eyebrow={new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} title="Workspace overview" description="Your collections, music library and DJ crates in one place." action={<button className="button button-primary" onClick={onCreateCollection}><Plus size={17} /> Create collection</button>} />
    <div className="stats-grid">{stats.map((stat) => <StatCard key={stat.label} {...stat} />)}</div>
    <div className="content-grid overview-grid">
      <section className="panel activity-panel"><div className="panel-head"><div><span className="panel-kicker">Latest activity</span><h2>Recent tracks</h2></div><button className="text-button" onClick={() => navigate('library')}>Open library <ArrowUpRight size={14} /></button></div>{state.tracks.length ? <div className="collection-list">{state.tracks.slice(0, 4).map((track) => <div className="collection-row" key={track.id}><div className="mini-cover track-cover">{track.artwork && <img src={track.artwork} alt="" />}</div><div className="collection-row-name"><strong>{track.title}</strong><span>{track.artist} · {track.platform}</span></div><span className="muted-text">{relativeDate(track.submittedAt)}</span></div>)}</div> : <EmptyState title="No tracks yet" description="Share a collection link to start adding tracks." />}</section>
      <section className="panel quick-panel"><div className="panel-head"><div><span className="panel-kicker">Quick actions</span><h2>Get started</h2></div><Music2 size={18} className="accent-icon" /></div><div className="quick-actions"><button onClick={onCreateCollection}><span className="quick-icon lime-bg"><Plus size={17} /></span><span><strong>New collection</strong><small>Collect tracks for an event</small></span><ChevronRight size={16} /></button><button onClick={() => navigate('library')}><span className="quick-icon purple-bg"><Library size={17} /></span><span><strong>Open music library</strong><small>{state.tracks.length} tracks available</small></span><ChevronRight size={16} /></button><button onClick={() => navigate('crates')}><span className="quick-icon blue-bg"><ListMusic size={17} /></span><span><strong>Open DJ crates</strong><small>{state.crates.length} crates</small></span><ChevronRight size={16} /></button></div></section>
    </div>
    <div className="content-grid lower-grid"><section className="panel collection-panel"><div className="panel-head"><div><span className="panel-kicker">Your spaces</span><h2>Recent collections</h2></div><button className="text-button" onClick={() => navigate('collections')}>See all <ArrowUpRight size={14} /></button></div><div className="collection-list">{state.collections.length ? state.collections.slice(0, 3).map((collection) => <CollectionRow key={collection.id} collection={collection} onCopy={onCopy} />) : <EmptyState title="No collections yet" description="Create a collection to get a shareable link." />}</div></section><section className="panel artist-panel"><div className="panel-head"><div><span className="panel-kicker">Across your library</span><h2>Top artists</h2></div></div>{topArtists.length ? <div className="artist-list">{topArtists.map(([artist, count], index) => <div className="artist-row" key={artist}><span className={`rank rank-${index + 1}`}>{String(index + 1).padStart(2, '0')}</span><strong>{artist}</strong><span className="artist-count">{count} {count === 1 ? 'track' : 'tracks'}</span></div>)}</div> : <EmptyState title="No artist data" description="Tracks added to collections will appear here." />}</section></div>
  </>;
}

function CollectionsView({ state, onCreate, onCopy, onQr, onViewTracks, onDelete }: { state: WorkspaceState; onCreate: () => void; onCopy: (collection: Collection) => void; onQr: (collection: Collection) => void; onViewTracks: (collection: Collection) => void; onDelete: (collection: Collection) => void }) {
  const [query, setQuery] = useState('');
  const visible = state.collections.filter((collection) => `${collection.name} ${collection.description}`.toLowerCase().includes(query.toLowerCase()));
  return <><PageHeader eyebrow="Workspace / Collections" title="Collections" description="Create a dedicated space for every event, party, or idea." action={<button className="button button-primary" onClick={onCreate}><Plus size={17} /> New collection</button>} /><div className="collection-toolbar"><div className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search collections" /></div><span className="toolbar-meta">{visible.length} collections</span></div><div className="collections-grid">{visible.map((collection) => <CollectionCard key={collection.id} collection={collection} onCopy={onCopy} onQr={onQr} onViewTracks={onViewTracks} onDelete={onDelete} />)}<button className="new-card" onClick={onCreate}><span><Plus size={20} /></span><strong>Create a collection</strong><small>Give your next event a home</small></button>{query && visible.length === 0 && <EmptyState title="No matching collections" description="Try a different search." />}</div></>;
}

function CollectionCard({ collection, onCopy, onQr, onViewTracks, onDelete }: { collection: Collection; onCopy: (collection: Collection) => void; onQr: (collection: Collection) => void; onViewTracks: (collection: Collection) => void; onDelete: (collection: Collection) => void }) {
  const date = collection.eventDate ? new Date(`${collection.eventDate}T12:00:00`).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No event date';
  return <article className="collection-card"><div className="collection-cover" style={{ backgroundImage: collection.cover ? `linear-gradient(180deg, transparent 20%, rgba(16,18,17,.86)), url(${collection.cover})` : undefined }}><div className="cover-top"><span className={`status-chip ${collection.submissionStatus}`}>{collection.submissionStatus === 'open' ? 'Open' : 'Paused'}</span></div><div className="cover-bottom"><span>{collection.visibility === 'public' ? 'Public collection' : 'Unlisted collection'}</span><h3>{collection.name}</h3></div></div><div className="collection-card-body"><p>{collection.description || 'No description'}</p><div className="collection-card-meta"><span><Clock3 size={14} /> {date}</span><span><Music2 size={14} /> {collection.trackIds.length} tracks</span></div><div className="card-actions"><a className="button button-secondary button-small" href={`/c/${collection.slug}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open page</a><button className="button button-secondary button-small" onClick={() => onViewTracks(collection)}><Music2 size={14} /> View tracks</button><button className="icon-button bordered" onClick={() => onCopy(collection)} aria-label="Copy collection link"><Link2 size={16} /></button><button className="icon-button bordered" onClick={() => onQr(collection)} aria-label="Open QR code"><QrCode size={16} /></button><button className="icon-button bordered danger-button" onClick={() => onDelete(collection)} aria-label={`Delete ${collection.name}`} title="Delete collection"><Trash2 size={16} /></button></div></div></article>;
}

function CollectionRow({ collection, onCopy }: { collection: Collection; onCopy: (collection: Collection) => void }) {
  return <div className="collection-row"><div className="mini-cover" style={{ backgroundImage: collection.cover ? `url(${collection.cover})` : undefined }} /><div className="collection-row-name"><strong>{collection.name}</strong><span>{collection.visibility} · {collection.submissionStatus}</span></div><span className="muted-text">{collection.trackIds.length} tracks</span><button className="icon-button" onClick={() => onCopy(collection)} aria-label="Copy link"><Copy size={16} /></button></div>;
}

function LibraryView({ state, onSaveMetadata, onSaveYouTubeSource }: { state: WorkspaceState; onSaveMetadata: (trackId: string, input: { genre: string | null; bpm: number | null; musicalKey: string | null }) => Promise<boolean>; onSaveYouTubeSource: (trackId: string, sourceUrl: string) => Promise<boolean> }) {
  const [query, setQuery] = useState('');
  const [edits, setEdits] = useState<Record<string, { genre: string; bpm: string; musicalKey: string }>>({});
  const [invalidTrackId, setInvalidTrackId] = useState('');
  const [youtubeTrack, setYoutubeTrack] = useState<Track | null>(null);
  const [youtubeResults, setYoutubeResults] = useState<ApiMusicTrack[]>([]);
  const [youtubeBusy, setYoutubeBusy] = useState(false);
  const [youtubeError, setYoutubeError] = useState('');
  const [savingVideoId, setSavingVideoId] = useState('');
  const tracks = state.tracks.filter((track) => `${track.title} ${track.artist} ${track.genre}`.toLowerCase().includes(query.toLowerCase()));
  const findYouTubeMatches = async (track: Track) => {
    setYoutubeTrack(track);
    setYoutubeResults([]);
    setYoutubeError('');
    setYoutubeBusy(true);
    try {
      const results = await api.searchMusic(`${track.artist} ${track.title}`, 'YouTube');
      setYoutubeResults(results);
      if (!results.length) setYoutubeError('No YouTube matches were found. Try the full YouTube search instead.');
    } catch (error) {
      setYoutubeError(error instanceof Error ? error.message : 'YouTube search is unavailable.');
    } finally {
      setYoutubeBusy(false);
    }
  };
  const saveYouTubeMatch = async (result: ApiMusicTrack) => {
    if (!youtubeTrack) return;
    setSavingVideoId(result.id);
    try {
      if (await onSaveYouTubeSource(youtubeTrack.id, result.sourceUrl)) setYoutubeTrack(null);
    } finally {
      setSavingVideoId('');
    }
  };
  const save = async (track: Track) => {
    const values = edits[track.id] ?? { genre: track.genre, bpm: track.bpm === undefined ? '' : String(track.bpm), musicalKey: track.musicalKey ?? '' };
    const bpm = values.bpm.trim() ? Number(values.bpm) : null;
    if (bpm !== null && (!Number.isInteger(bpm) || bpm < 0 || bpm > 300)) {
      setInvalidTrackId(track.id);
      return;
    }
    if (await onSaveMetadata(track.id, { genre: values.genre.trim() || null, bpm, musicalKey: values.musicalKey.trim() || null })) {
      setEdits((current) => { const next = { ...current }; delete next[track.id]; return next; });
      setInvalidTrackId('');
    }
  };
  return <><PageHeader eyebrow="Workspace / Music Library" title="Music library" description="Edit genre, BPM and key; find YouTube matches to use in crate exports." action={<button className="button button-primary" onClick={() => downloadText('musiccrate-library.csv', tracksToCsv(tracks), 'text/csv;charset=utf-8')} disabled={!tracks.length}><Download size={17} /> Export library</button>} /><div className="library-summary"><div className="library-hero"><div className="hero-icon"><Library size={22} /></div><div><span className="panel-kicker">Tracks in library</span><strong>{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}</strong><span>{new Set(tracks.map((track) => track.artist)).size} {new Set(tracks.map((track) => track.artist)).size === 1 ? 'artist' : 'artists'}</span></div></div></div><div className="collection-toolbar"><div className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your music library" /></div><span className="toolbar-meta">{tracks.length} visible tracks</span></div><section className="panel table-panel"><div className="data-table library-table"><div className="table-row table-header"><span>Track</span><span>Genre</span><span>BPM</span><span>Key</span><span>Energy</span><span>Source</span><span>Actions</span></div>{tracks.map((track) => {
    const values = edits[track.id] ?? { genre: track.genre, bpm: track.bpm === undefined ? '' : String(track.bpm), musicalKey: track.musicalKey ?? '' };
    const update = (field: keyof typeof values, value: string) => setEdits((current) => ({ ...current, [track.id]: { ...(current[track.id] ?? { genre: track.genre, bpm: track.bpm === undefined ? '' : String(track.bpm), musicalKey: track.musicalKey ?? '' }), [field]: value } }));
    return <div className="table-row" key={track.id}><div className="track-cell">{track.artwork && <img src={track.artwork} alt="" />}<div><strong>{track.title}</strong><span>{track.artist} · {track.album}</span></div></div><input className="library-metadata-input" aria-label={`${track.title} genre`} value={values.genre} maxLength={80} onChange={(event) => update('genre', event.target.value)} /><input className="library-metadata-input" aria-label={`${track.title} BPM`} type="number" min="0" max="300" value={values.bpm} onChange={(event) => update('bpm', event.target.value)} /><input className="library-metadata-input" aria-label={`${track.title} key`} value={values.musicalKey} maxLength={30} onChange={(event) => update('musicalKey', event.target.value)} /><div className="energy-cell"><span>{track.energy ?? '—'}</span><div className="energy-bar"><i style={{ width: `${track.energy ?? 0}%` }} /></div></div><span className="source-count"><i style={{ background: platformColors[track.platform] }} /> {track.platform}</span><div className="library-row-actions"><button className="button button-secondary button-small metadata-save" title={invalidTrackId === track.id ? 'Enter a BPM from 0 to 300.' : undefined} onClick={() => void save(track)} disabled={!edits[track.id]}>{invalidTrackId === track.id ? 'Invalid' : edits[track.id] ? 'Save' : 'Saved'}</button><button className="icon-button bordered" onClick={() => void findYouTubeMatches(track)} aria-label={`Find YouTube Music link for ${track.title}`} title="Find YouTube Music link"><Youtube size={16} /></button></div></div>;
  })}{!tracks.length && <EmptyState title="Your library is empty" description="Add a track to a collection to start your library." />}</div></section>
    {youtubeTrack && <Modal title="Choose a YouTube Music match" subtitle={`${youtubeTrack.artist} — ${youtubeTrack.title}. Review the title and channel before saving.`} onClose={() => setYoutubeTrack(null)} className="youtube-picker-modal">
      <a className="button button-secondary youtube-search-link" href={`https://music.youtube.com/search?q=${encodeURIComponent(`${youtubeTrack.artist} ${youtubeTrack.title}`)}`} target="_blank" rel="noreferrer">Open YouTube Music search <ExternalLink size={14} /></a>
      {youtubeBusy && <p className="search-message" role="status">Searching YouTube…</p>}
      {youtubeError && <p className="form-error" role="status">{youtubeError}</p>}
      {youtubeResults.length > 0 && <div className="youtube-match-list">{youtubeResults.map((result) => <div className="youtube-match" key={result.id}>{result.artworkUrl ? <img src={result.artworkUrl} alt="" /> : <span className="result-art"><Music2 size={17} /></span>}<div className="youtube-match-copy"><strong>{result.title}</strong><span>{result.artist}</span><a href={result.sourceUrl} target="_blank" rel="noreferrer">Preview video <ExternalLink size={12} /></a></div><button className="button button-secondary button-small" disabled={savingVideoId !== ''} onClick={() => void saveYouTubeMatch(result)}>{savingVideoId === result.id ? 'Saving…' : 'Use link'}</button></div>)}</div>}
    </Modal>}
  </>;
}

function CratesView({ state, onCreate, onDelete, onToggle, navigate }: { state: WorkspaceState; onCreate: () => void; onDelete: (crate: Crate) => void; onToggle: (crateId: string, trackId: string) => void; navigate: (view: View) => void }) {
  const [selectedCrateId, setSelectedCrateId] = useState(state.crates[0]?.id ?? '');
  useEffect(() => {
    if (!state.crates.some((crate) => crate.id === selectedCrateId)) setSelectedCrateId(state.crates[0]?.id ?? '');
  }, [state.crates, selectedCrateId]);
  const selectedCrate = state.crates.find((crate) => crate.id === selectedCrateId) ?? state.crates[0];
  const availableTracks = state.tracks;
  const crateTracks = availableTracks.filter((track) => selectedCrate?.trackIds.includes(track.id));
  const energyValues = crateTracks.flatMap((track) => track.energy === undefined ? [] : [track.energy]);
  const averageEnergy = energyValues.length ? `${Math.round(energyValues.reduce((sum, energy) => sum + energy, 0) / energyValues.length)}%` : '—';
  return <>
    <PageHeader eyebrow="Workspace / DJ Crates" title="DJ crates" description="Organise tracks from any collection into focused sets." action={<div className="crate-page-actions"><button className="button button-secondary danger-button" disabled={!selectedCrate} onClick={() => selectedCrate && onDelete(selectedCrate)}><Trash2 size={16} /> Delete crate</button><button className="button button-primary" onClick={onCreate}><Plus size={17} /> New crate</button></div>} />
    <div className="crate-layout">
      <aside className="crate-sidebar panel">
        <div className="crate-sidebar-head"><span className="panel-kicker">Your crates</span><button className="icon-button" onClick={onCreate} aria-label="Create crate"><Plus size={17} /></button></div>
        {state.crates.map((crate) => <button key={crate.id} className={`crate-nav-row ${selectedCrate?.id === crate.id ? 'active' : ''}`} onClick={() => setSelectedCrateId(crate.id)}><span className="crate-color" style={{ background: crate.color }} /><span><strong>{crate.name}</strong><small>{crate.trackIds.length} tracks</small></span><ChevronRight size={15} /></button>)}
        <button className="crate-nav-row dashed" onClick={onCreate}><Plus size={16} /><span>Add a new crate</span></button>
      </aside>
      <section className="crate-main">
        <div className="crate-main-head">
          <div className="crate-title"><span className="crate-title-dot" style={{ background: selectedCrate?.color }} /><div><span className="panel-kicker">DJ crate</span><h2>{selectedCrate?.name ?? 'Create your first crate'}</h2><p>{selectedCrate?.description ?? 'Create a crate, then add tracks from a collection.'}</p></div></div>
          <div className="crate-actions"><button className="button button-secondary" disabled={!selectedCrate || !crateTracks.length} onClick={() => selectedCrate && downloadText(`${selectedCrate.name.toLowerCase().replaceAll(' ', '-')}.csv`, tracksToCsv(crateTracks), 'text/csv;charset=utf-8')}><FileDown size={16} /> CSV</button><button className="button button-primary" disabled={!selectedCrate || !crateTracks.length} onClick={() => selectedCrate && downloadText(`${selectedCrate.name.toLowerCase().replaceAll(' ', '-')}.m3u`, tracksToM3u(crateTracks))}><CloudDownload size={16} /> Export M3U</button></div>
        </div>
        <div className="crate-stat-row"><div><span>Tracks</span><strong>{crateTracks.length}</strong></div><div><span>Avg. energy</span><strong>{averageEnergy}</strong></div><div><span>Genres</span><strong>{new Set(crateTracks.map((track) => track.genre).filter(Boolean)).size}</strong></div></div>
        <section className="panel crate-track-panel">
          <div className="panel-head"><div><span className="panel-kicker">Crate contents</span><h2>{crateTracks.length ? 'Selected tracks' : 'Add from your library'}</h2></div></div>
          {availableTracks.map((track) => <label className={`crate-track-row ${selectedCrate?.trackIds.includes(track.id) ? 'selected' : ''}`} key={track.id}><input type="checkbox" disabled={!selectedCrate} checked={selectedCrate?.trackIds.includes(track.id) ?? false} onChange={() => selectedCrate && onToggle(selectedCrate.id, track.id)} />{track.artwork && <img src={track.artwork} alt="" />}<div className="crate-track-name"><strong>{track.title}</strong><span>{track.artist} · {track.genre}</span></div><span className="mono-text">{track.bpm ?? '—'} <em>{track.musicalKey ?? '—'}</em></span><span className="energy-value">{track.energy === undefined ? '—' : `${track.energy}%`}</span></label>)}
          {!availableTracks.length && <div className="crate-empty-state"><EmptyState title="Your library is empty" description="Create a collection and add a track to start your library." /><button className="button button-secondary" onClick={() => navigate('collections')}>Go to collections <ArrowUpRight size={14} /></button></div>}
        </section>
      </section>
    </div>
  </>;
}

function ContributorsView({ state }: { state: WorkspaceState }) {
  const contributors = Object.entries(state.tracks.reduce<Record<string, Track[]>>((groups, track) => {
    (groups[track.submittedBy] ??= []).push(track);
    return groups;
  }, {})).map(([name, tracks]) => ({ name, tracks, last: tracks.reduce((latest, track) => track.submittedAt > latest ? track.submittedAt : latest, '') })).sort((a, b) => b.tracks.length - a.tracks.length);
  return <><PageHeader eyebrow="Workspace / Contributors" title="Contributors" description="See who is shaping each collection." /><div className="contributor-cards"><div><Users size={18} /><strong>{contributors.length}</strong><span>unique contributors</span></div><div><Music2 size={18} /><strong>{state.tracks.length}</strong><span>unique tracks</span></div><div><Heart size={18} /><strong>{state.collections.length}</strong><span>active collections</span></div></div><section className="panel table-panel"><div className="table-panel-head"><div><span className="panel-kicker">People behind the picks</span><h2>Contributor activity</h2></div></div><div className="data-table contributors-table"><div className="table-row table-header"><span>Contributor</span><span>Tracks added</span><span>Last added</span></div>{contributors.map((contributor, index) => <div className="table-row" key={contributor.name}><div className="contributor-cell"><div className={`small-avatar avatar-${index % 4}`}>{contributor.name.slice(0, 2).toUpperCase()}</div><strong>{contributor.name}</strong></div><span>{contributor.tracks.length}</span><span className="muted-text">{relativeDate(contributor.last)}</span></div>)}{!contributors.length && <EmptyState title="No contributors yet" description="Contributor activity appears when tracks are added to collections." />}</div></section></>;
}

function AnalyticsView({ state }: { state: WorkspaceState }) {
  const platforms = Object.entries(state.tracks.reduce<Record<string, number>>((acc, track) => { acc[track.platform] = (acc[track.platform] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]);
  const genres = Object.entries(state.tracks.reduce<Record<string, number>>((counts, track) => {
    const genre = track.genre.trim();
    if (genre && genre !== 'Uncategorized') counts[genre] = (counts[genre] ?? 0) + 1;
    return counts;
  }, {})).sort((a, b) => b[1] - a[1]);
  return <><PageHeader eyebrow="Workspace / Analytics" title="Collection analytics" description="Summary of the tracks and sources in your workspace." /><div className="analytics-grid"><section className="panel analytic-card"><div className="panel-head"><div><span className="panel-kicker">Track library</span><h2>{state.tracks.length} unique tracks</h2></div></div><p className="settings-description">Tracks are added to the library as soon as they are added to a collection.</p></section><section className="panel analytic-card"><div className="panel-head"><div><span className="panel-kicker">Platform mix</span><h2>Sources</h2></div></div>{platforms.length ? <div className="platform-list">{platforms.map(([platform, count]) => <div className="platform-row" key={platform}><span className="platform-dot" style={{ background: platformColors[platform] }} /><strong>{platform}</strong><span>{count}</span><div className="progress"><i style={{ width: `${count / state.tracks.length * 100}%`, background: platformColors[platform] }} /></div></div>)}</div> : <EmptyState title="No source data" description="Track sources will be summarised here." />}</section><section className="panel analytic-card"><div className="panel-head"><div><span className="panel-kicker">Genres</span><h2>Top genres</h2></div></div>{genres.length ? <div className="genre-bars">{genres.map(([genre, count]) => <div className="genre-bar-row" key={genre}><div><span>{genre}</span><strong>{count}</strong></div><div className="genre-bar"><i style={{ width: `${count / Math.max(...genres.map(([, value]) => value)) * 100}%` }} /></div></div>)}</div> : <EmptyState title="No genre data" description="Genres will appear when tracks are categorised." />}</section></div></>;
}

function SettingsView({ state, apiAvailable, apiUser, onConnect }: { state: WorkspaceState; apiAvailable: boolean; apiUser: ApiUser | null; onConnect: () => void }) {
  return <><PageHeader eyebrow="Workspace / Settings" title="Settings" description="Manage your MusicCrate workspace connection." /><section className="panel settings-card"><span className="panel-kicker">Workspace connection</span><h2>{apiUser ? 'Connected workspace' : 'Local workspace'}</h2><p className="settings-description">{apiUser ? 'Your collections, tracks and crates are stored in the local D1 database.' : apiAvailable ? 'The local API is ready. Connect an account to save and share your workspace.' : 'The API is not reachable. Start the app with npm run dev.'}</p><div className="connection-row"><span className={apiAvailable ? 'status-dot' : 'status-dot offline'} /><div><strong>{apiUser ? apiUser.displayName : apiAvailable ? 'API available' : 'API unavailable'}</strong><small>{state.collections.length} collections · {state.tracks.length} tracks</small></div><span className="tag-pill">{apiUser ? 'Connected' : apiAvailable ? 'Ready' : 'Offline'}</span></div><div className="settings-button-row"><button className="button button-secondary" onClick={onConnect}><Link2 size={16} /> {apiUser ? 'Manage account' : 'Sign in or create account'}</button></div></section></>;
}

function PublicCollectionPage({ slug }: { slug: string }) {
  const [remoteCollection, setRemoteCollection] = useState<Collection | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [artworkUrl, setArtworkUrl] = useState('');
  const [durationMs, setDurationMs] = useState<number | undefined>();
  const [platform, setPlatform] = useState<Track['platform']>('Manual');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'search' | 'manual'>('search');
  const [searchProvider, setSearchProvider] = useState<'Spotify' | 'YouTube' | 'iTunes'>('iTunes');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ApiMusicTrack[]>([]);
  const [searchMessage, setSearchMessage] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [resolveBusy, setResolveBusy] = useState(false);
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [trackMetadata, setTrackMetadata] = useState<ApiMusicMetadata>({ sources: [], warnings: [] });
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const remote = await api.publicCollection(slug);
        if (mounted) setRemoteCollection({ id: remote.id, name: remote.name, description: remote.description, cover: remote.coverUrl || '', eventDate: remote.eventDate || '', visibility: remote.visibility, submissionStatus: remote.submissionStatus, slug: remote.slug, trackIds: [] });
      } catch (loadError) {
        if (mounted) setError(loadError instanceof Error && 'status' in loadError && loadError.status === 404 ? 'This collection could not be found.' : 'The collection service is unavailable. Try again later.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [slug]);
  const collection = remoteCollection;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!collection) return;
    setBusy(true);
    try {
      await api.submit(slug, { title: title.trim(), artist: artist.trim(), album: album.trim(), artworkUrl: artworkUrl || undefined, durationMs, genre: trackMetadata.genre, bpm: trackMetadata.bpm, musicalKey: trackMetadata.musicalKey, energy: trackMetadata.energy, explicit: trackMetadata.explicit, isrc: trackMetadata.isrc, sourceUrl: url.trim(), platform, contributorName: name.trim() || 'Anonymous', message: message.trim() });
      setSubmitted(true);
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : 'Could not add this track to the collection.');
    } finally {
      setBusy(false);
    }
  };
  const searchTracks = async () => {
    if (!searchQuery.trim()) {
      setSearchMessage('Enter a song or artist to search.');
      return;
    }
    setSearchBusy(true);
    setSearchMessage('');
    setError('');
    try {
      const results = await api.searchMusic(searchQuery, searchProvider);
      setSearchResults(results);
      if (!results.length) setSearchMessage('No matching tracks were found.');
    } catch (searchError) {
      setSearchResults([]);
      setSearchMessage(searchError instanceof Error ? searchError.message : 'Track search is unavailable.');
    } finally {
      setSearchBusy(false);
    }
  };
  const enrichSelectedTrack = async (trackTitle: string, trackArtist: string, sourceUrl: string) => {
    setMetadataBusy(true);
    setTrackMetadata({ sources: [], warnings: [] });
    try {
      const metadata = await api.enrichMusicMetadata(trackTitle, trackArtist, sourceUrl || undefined);
      setTrackMetadata(metadata);
      if (metadata.album) setAlbum((current) => current || metadata.album || '');
      if (metadata.artworkUrl) setArtworkUrl((current) => current || metadata.artworkUrl || '');
      if (metadata.durationMs) setDurationMs((current) => current ?? metadata.durationMs);
    } catch (metadataError) {
      setTrackMetadata({ sources: [], warnings: [metadataError instanceof Error ? metadataError.message : 'Metadata lookup failed.'] });
    } finally {
      setMetadataBusy(false);
    }
  };
  const selectSearchResult = (track: ApiMusicTrack) => {
    setTitle(track.title);
    setArtist(track.artist);
    setAlbum(track.album);
    setUrl(track.sourceUrl);
    setPlatform(track.platform);
    setArtworkUrl(track.artworkUrl);
    setDurationMs(track.durationMs);
    void enrichSelectedTrack(track.title, track.artist, track.sourceUrl);
    setMode('manual');
    setSearchMessage('');
    void enrichSelectedTrack(track.title, track.artist, track.sourceUrl);
  };
  const resolveLink = async () => {
    if (!url.trim()) {
      setError('Paste a supported Spotify, YouTube, Deezer or Apple Music track link first.');
      return;
    }
    setResolveBusy(true);
    setError('');
    try {
      const track = await api.resolveMusicUrl(url.trim());
      setTitle(track.title);
      setArtist(track.artist);
      setAlbum(track.album);
      setPlatform(track.platform);
      setArtworkUrl(track.artworkUrl);
      setDurationMs(track.durationMs);
    } catch (resolveError) {
      setError(resolveError instanceof Error ? resolveError.message : 'Track details could not be resolved.');
    } finally {
      setResolveBusy(false);
    }
  };
  if (loading || !collection) return <div className="public-shell"><PublicBrand /><div className="success-card"><span className="public-eyebrow">{loading ? 'Loading collection' : 'Collection unavailable'}</span><h1>{loading ? 'Getting the collection ready.' : 'This collection is unavailable.'}</h1><p>{loading ? 'Please wait while we load the collection.' : error || 'Ask the organiser for a fresh MusicCrate link.'}</p><a className="button button-secondary" href="/">Back to MusicCrate</a></div><PublicFooter /></div>;
  if (submitted) return <div className="public-shell"><PublicBrand /><div className="success-card"><div className="success-mark"><Check size={28} /></div><span className="public-eyebrow">Track added</span><h1>Thanks for adding a track.</h1><p>Your track is now in this collection and available to add to a crate.</p><button className="button button-primary" onClick={() => { setSubmitted(false); setTitle(''); setArtist(''); setAlbum(''); setArtworkUrl(''); setDurationMs(undefined); setUrl(''); setMessage(''); setTrackMetadata({ sources: [], warnings: [] }); }}>Add another track</button></div><PublicFooter /></div>;
  return (
    <div className="public-shell">
      <PublicBrand />
      <main className="public-main">
        <div className="public-collection-hero">
          {collection.cover && <img src={collection.cover} alt="" />}
          <div>
            <span className="public-eyebrow">You’re adding to</span>
            <h1>{collection.name}</h1>
            <p>{collection.description}</p>
            <span className="public-open"><span className={collection.submissionStatus === 'open' ? 'live-dot' : 'status-dot offline'} /> {collection.submissionStatus === 'open' ? 'Collection is open' : 'Collection is paused'}</span>
          </div>
        </div>
        {collection.submissionStatus === 'open' ? (
          <form className="public-form" onSubmit={submit}>
            <div className="public-form-head"><div><span className="public-eyebrow">Add to collection</span><h2>What should we play?</h2></div></div>
            <div className="mode-toggle">
              <button type="button" className={mode === 'search' ? 'active' : ''} onClick={() => setMode('search')}><Search size={16} /> Search music</button>
              <button type="button" className={mode === 'manual' ? 'active' : ''} onClick={() => setMode('manual')}><Link2 size={16} /> Enter manually</button>
            </div>
            {mode === 'search' && <div className="music-search">
              <div className="music-search-row">
                <label className="field-label">Provider<select value={searchProvider} onChange={(event) => setSearchProvider(event.target.value as typeof searchProvider)}><option value="iTunes">Public catalog</option><option>Spotify</option><option>YouTube</option></select></label>
                <label className="field-label">Song or artist<input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void searchTracks(); } }} /></label>
                <button className="button button-secondary" type="button" onClick={() => void searchTracks()} disabled={searchBusy}>{searchBusy ? 'Searching…' : 'Search'}</button>
              </div>
              {searchMessage && <p className="search-message" role="status">{searchMessage}</p>}
              {searchResults.length > 0 && <div className="music-search-results">{searchResults.map((track) => <button className="music-search-result" type="button" key={`${track.platform}-${track.id}`} onClick={() => selectSearchResult(track)}>{track.artworkUrl ? <img src={track.artworkUrl} alt="" /> : <span className="result-art"><Music2 size={17} /></span>}<span className="result-copy"><strong>{track.title}</strong><small>{track.artist}{track.album ? ` · ${track.album}` : ''}</small></span><span className="platform-mini">{track.platform}</span></button>)}</div>}
            </div>}
            <label className="field-label">Music link <span className="optional">optional</span><div className="resolve-row"><input type="url" value={url} onChange={(event) => { setUrl(event.target.value); setTrackMetadata({ sources: [], warnings: [] }); }} /><button className="button button-secondary" type="button" onClick={() => void resolveLink()} disabled={resolveBusy}>{resolveBusy ? 'Resolving…' : 'Get details'}</button></div></label>
            <div className="manual-grid">
              <label className="field-label">Track title<input value={title} onChange={(event) => { setTitle(event.target.value); setTrackMetadata({ sources: [], warnings: [] }); }} required maxLength={200} /></label>
              <label className="field-label">Artist<input value={artist} onChange={(event) => { setArtist(event.target.value); setTrackMetadata({ sources: [], warnings: [] }); }} required maxLength={200} /></label>
            </div>
            <label className="field-label">Album <span className="optional">optional</span><input value={album} onChange={(event) => setAlbum(event.target.value)} maxLength={200} /></label>
            <div className="metadata-lookup-row"><button className="button button-secondary button-small" type="button" onClick={() => void enrichSelectedTrack(title, artist, url.trim())} disabled={metadataBusy || !title.trim() || !artist.trim()}>{metadataBusy ? 'Finding metadata…' : 'Find track metadata'}</button><span>Genre, duration and artwork are searched publicly; BPM and key may need Spotify or manual entry.</span></div>
            {(trackMetadata.sources.length > 0 || trackMetadata.warnings.length > 0) && <div className="metadata-feedback" role="status">{trackMetadata.sources.length > 0 && <span>Found from {trackMetadata.sources.join(', ')}.</span>}{trackMetadata.warnings.map((warning) => <span key={warning}>{warning}</span>)}</div>}
            <label className="field-label">Platform<select value={platform} onChange={(event) => setPlatform(event.target.value as Track['platform'])}><option>Manual</option><option>Spotify</option><option>YouTube</option><option>Apple Music</option><option>SoundCloud</option><option>Deezer</option><option>TIDAL</option></select></label>
            <div className="public-divider" />
            <label className="field-label">Your name <span className="optional">optional</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} /></label>
            <label className="field-label">Message <span className="optional">optional</span><textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={500} rows={3} /></label>
            {error && <p className="form-error"><XCircle size={14} /> {error}</p>}
            <button className="button button-primary public-submit" type="submit" disabled={busy || metadataBusy}><Music2 size={17} /> {busy ? 'Adding…' : 'Add to collection'} <ArrowUpRight size={16} /></button>
            <p className="privacy-note">No account needed. Your name is only used to credit your contribution.</p>
          </form>
        ) : <div className="success-card"><span className="public-eyebrow">Collection paused</span><h1>This collection is not accepting tracks.</h1><p>Check back with the organiser for an updated link.</p></div>}
      </main>
      <PublicFooter />
    </div>
  );
}

function PublicBrand() { return <header className="public-header"><a href="/" className="brand-lockup"><div className="brand-mark"><img src="/favicon.svg" alt="" /></div><div><div className="brand-name">MusicCrate</div><div className="brand-byline">by Llywellyn Labs</div></div></a><span className="public-tagline">Collect. Curate. Create your crate.</span></header>; }
function PublicFooter() { return <footer className="public-footer"><span>MusicCrate by Llywellyn Labs</span><span>Built for shared listening.</span></footer>; }

function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) { return <div className="page-header"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{action && <div className="page-header-action">{action}</div>}</div>; }
function StatCard({ label, value, icon: Icon, tone }: { label: string; value: number; icon: LucideIcon; tone: string }) { return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={18} /></div><div className="stat-copy"><span>{label}</span><strong>{value.toLocaleString()}</strong></div></div>; }
function EmptyState({ title, description }: { title: string; description: string }) { return <div className="empty-state"><strong>{title}</strong><span>{description}</span></div>; }
function relativeDate(value?: string) { if (!value) return '—'; const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86400000)); return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`; }
function isYouTubeMusicUrl(value: string) { try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'music.youtube.com' && url.pathname === '/watch' && Boolean(url.searchParams.get('v')); } catch { return false; } }
function formatYouTubeAutoLinkMessage(result: { linked: number; unmatched: number; alreadyLinked: number; error: string }, total: number) {
  const messages: string[] = [];
  if (result.linked) messages.push(`${result.linked} YouTube Music ${result.linked === 1 ? 'link selected' : 'links selected'} automatically`);
  if (result.alreadyLinked) messages.push(`${result.alreadyLinked} ${result.alreadyLinked === 1 ? 'track already had' : 'tracks already had'} a YouTube Music link`);
  if (result.unmatched) messages.push(`${result.unmatched} ${result.unmatched === 1 ? 'track had' : 'tracks had'} no confident match; choose a link in the Music Library`);
  if (result.error) messages.push(`Automatic search stopped: ${result.error}`);
  if (!messages.length) messages.push(total ? 'No confident YouTube Music matches were found; choose links in the Music Library' : 'No tracks to link');
  return messages.join('. ') + '.';
}

function CollectionTracksModal({ collection, tracks, crates, onClose, onAddToCrate, onCreateCrate }: { collection: Collection; tracks: Track[]; crates: Crate[]; onClose: () => void; onAddToCrate: (crateId: string, trackId: string) => void; onCreateCrate: (collection: Collection) => void }) {
  const [selectedCrateId, setSelectedCrateId] = useState(crates[0]?.id ?? '');
  useEffect(() => {
    if (!crates.some((crate) => crate.id === selectedCrateId)) setSelectedCrateId(crates[0]?.id ?? '');
  }, [crates, selectedCrateId]);
  const selectedCrate = crates.find((crate) => crate.id === selectedCrateId);
  return <Modal className="collection-tracks-modal" title={`${collection.name} tracks`} subtitle={`${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'} in this collection`} onClose={onClose}>
    <div className="collection-track-toolbar">
      <label className="field-label">Add tracks to an existing crate<select value={selectedCrateId} onChange={(event) => setSelectedCrateId(event.target.value)}><option value="">Select a crate</option>{crates.map((crate) => <option key={crate.id} value={crate.id}>{crate.name}</option>)}</select></label>
      <button className="button button-primary" disabled={!tracks.length} onClick={() => onCreateCrate(collection)}><Plus size={16} /> Create crate from all tracks</button>
    </div>
    {tracks.length ? <div className="collection-track-list">{tracks.map((track) => {
      const alreadyAdded = selectedCrate?.trackIds.includes(track.id) ?? false;
      return <div className="collection-track-item" key={track.id}>
        <div className="track-cell">{track.artwork && <img src={track.artwork} alt="" />}<div><strong>{track.title}</strong><span>{track.artist}{track.album ? ` · ${track.album}` : ''}</span></div></div>
        <span className="platform-cell"><i className="platform-dot" style={{ background: platformColors[track.platform] }} />{track.platform}</span>
        <button className={`button button-small ${alreadyAdded ? 'button-secondary' : 'button-primary'}`} disabled={!selectedCrate || alreadyAdded} onClick={() => selectedCrate && onAddToCrate(selectedCrate.id, track.id)}>{alreadyAdded ? 'In crate' : 'Add to crate'}</button>
      </div>;
    })}</div> : <EmptyState title="No tracks in this collection yet" description="Tracks will appear here as soon as someone submits a request." />}
  </Modal>;
}

function CreateCollectionModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (values: { name: string; description: string; eventDate: string; visibility: Collection['visibility'] }) => void }) {
  const [name, setName] = useState(''); const [description, setDescription] = useState(''); const [eventDate, setEventDate] = useState(''); const [visibility, setVisibility] = useState<Collection['visibility']>('public');
  return <Modal title="Create a collection" subtitle="Give your event a place for requests to land." onClose={onClose}><form onSubmit={(event) => { event.preventDefault(); onSubmit({ name, description, eventDate, visibility }); }}><label className="field-label">Collection name<input autoFocus required value={name} onChange={(event) => setName(event.target.value)} /></label><label className="field-label">Description <span className="optional">optional</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} /></label><div className="manual-grid"><label className="field-label">Event date <span className="optional">optional</span><input type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} /></label><label className="field-label">Visibility<select value={visibility} onChange={(event) => setVisibility(event.target.value as Collection['visibility'])}><option value="public">Public</option><option value="unlisted">Unlisted</option></select></label></div><div className="modal-info"><Link2 size={16} /><span>Your share link and QR code will be generated when you save.</span></div><div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary"><Plus size={16} /> Create collection</button></div></form></Modal>;
}
function CreateCrateModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (values: { name: string; description: string }) => void }) { const [name, setName] = useState(''); const [description, setDescription] = useState(''); return <Modal title="Create a DJ crate" subtitle="Give a focused moment of your set a name." onClose={onClose}><form onSubmit={(event) => { event.preventDefault(); onSubmit({ name, description }); }}><label className="field-label">Crate name<input autoFocus required value={name} onChange={(event) => setName(event.target.value)} /></label><label className="field-label">Description <span className="optional">optional</span><textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3} /></label><div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary"><Plus size={16} /> Create crate</button></div></form></Modal>; }
function AuthModal({ apiAvailable, apiUser, onClose, onSubmit, onLogout }: { apiAvailable: boolean; apiUser: ApiUser | null; onClose: () => void; onSubmit: (mode: 'login' | 'register', values: { email: string; password: string; displayName: string }) => Promise<void>; onLogout: () => Promise<void> }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [displayName, setDisplayName] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (apiUser) return <Modal title="Cloud workspace" subtitle="Your collection data is synced through Cloudflare D1." onClose={onClose}><div className="account-card"><div className="user-avatar">{apiUser.displayName.slice(0, 2).toUpperCase()}</div><div><strong>{apiUser.displayName}</strong><span>{apiUser.email}</span></div></div><div className="modal-actions"><button className="button button-secondary" onClick={() => { void onLogout(); onClose(); }}><X size={16} /> Sign out</button><button className="button button-primary" onClick={onClose}>Done</button></div></Modal>;
  return <Modal title="Connect your workspace" subtitle={apiAvailable ? 'Sign in to sync collections across devices.' : 'Start the local app and API to enable accounts.'} onClose={onClose}>{!apiAvailable ? <div className="modal-info"><XCircle size={16} /><span>Local API is not reachable. Run <code>npm run dev</code>, then refresh this page.</span></div> : <><div className="auth-tabs"><button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>Sign in</button><button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>Create account</button></div><form onSubmit={async (event) => { event.preventDefault(); setError(''); setBusy(true); try { await onSubmit(mode, { email, password, displayName }); } catch (authError) { setError(authError instanceof Error ? authError.message : 'Could not connect to the workspace.'); } finally { setBusy(false); } }}>{mode === 'register' && <label className="field-label">Display name<input required value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>}<label className="field-label">Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label className="field-label">Password<input required minLength={10} type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <p className="form-error"><XCircle size={14} /> {error}</p>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Connecting…' : mode === 'login' ? 'Sign in' : 'Create account'}</button></div></form></>}</Modal>;
}
function Modal({ title, subtitle, onClose, children, className = '' }: { title: string; subtitle: string; onClose: () => void; children: ReactNode; className?: string }) { return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><div className={`modal ${className}`} role="dialog" aria-modal="true"><div className="modal-head"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>{children}</div></div>; }
function QrModal({ collection, onClose }: { collection: Collection; onClose: () => void }) { const [data, setData] = useState(''); const url = `${window.location.origin}/c/${collection.slug}`; useEffect(() => { QRCode.toDataURL(url, { width: 720, margin: 2, color: { dark: '#000000', light: '#ffffff' } }).then(setData); }, [url]); return <Modal title="Share collection" subtitle="Anyone with this QR code can submit a request." onClose={onClose}><div className="qr-layout"><div className="qr-image-wrap">{data ? <img src={data} alt={`QR code for ${collection.name}`} /> : <div className="qr-loading"><QrCode size={24} /></div>}</div><div className="qr-details"><span className="panel-kicker">{collection.name}</span><h3>Scan to submit music</h3><p>Print this code, add it to a story, or share the link directly.</p><div className="share-url"><Link2 size={15} /><span>{url.replace(window.location.origin, '')}</span><button className="icon-button" onClick={async () => { try { await navigator.clipboard.writeText(url); } catch { /* noop */ } }}><Copy size={15} /></button></div><div className="modal-actions"><a className="button button-primary" href={data} download={`${collection.slug}-qr.png`}><Download size={16} /> Download PNG</a><a className="button button-secondary" href={url} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open page</a></div></div></div></Modal>; }

export default App;
