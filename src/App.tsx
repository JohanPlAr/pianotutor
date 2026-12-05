import {
  useEffect,
  useMemo,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { PracticePlayer, type PracticePlayerState } from './audio/PracticePlayer';
import {
  SpotifyReferencePlayer,
  type SpotifyReferenceState,
  type SpotifyTrackResult,
} from './audio/SpotifyReferencePlayer';
import { PianoKeyboard, type ActivePianoNote } from './components/PianoKeyboard';
import { PianoRollCanvas } from './components/PianoRollCanvas';
import { demoSong } from './data/demoSong';
import { parseMidiFile } from './data/importMidi';
import { SONG_CATALOG } from './data/songCatalog';
import {
  isHandTrack,
  type SongTimeline,
  type TrackRole,
} from './domain/song';
import {
  FULL_PIANO_RANGE,
  getAutoFitMidiRange,
  getPianoNoteName,
  type MidiRange,
} from './piano/keyboardGeometry';

type PlaybackMode = 'practice' | 'spotify';
const ROLE_LABELS: Record<TrackRole, string> = {
  right: 'Right Hand · Melody',
  left: 'Left Hand · Bass/Chords',
  backing: 'Backing Audio Only',
  muted: 'Muted',
};

export function App() {
  const [song, setSong] = useState<SongTimeline>(demoSong);
  const player = useMemo(() => new PracticePlayer(song), [song]);
  const spotify = useMemo(() => new SpotifyReferencePlayer(), []);
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('practice');
  const [focusMode, setFocusMode] = useState(false);
  const [playerState, setPlayerState] = useState<PracticePlayerState>(
    player.getState(),
  );
  const [spotifyState, setSpotifyState] = useState<SpotifyReferenceState>(
    spotify.getState(),
  );
  const [autoFit, setAutoFit] = useState(true);
  const [showNoteNames, setShowNoteNames] = useState(true);
  const [activeNotes, setActiveNotes] = useState<ActivePianoNote[]>([]);
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const [midiError, setMidiError] = useState<string | null>(null);
  const [catalogLoadingId, setCatalogLoadingId] = useState<string | null>(null);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [fallSpeed, setFallSpeed] = useState(125);
  const [latencyOffset, setLatencyOffset] = useState(0);
  const [leftMuted, setLeftMuted] = useState(false);
  const [rightMuted, setRightMuted] = useState(false);
  const [backingMuted, setBackingMuted] = useState(false);
  const [pianoMuted, setPianoMuted] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStartMs, setLoopStartMs] = useState(0);
  const [loopEndMs, setLoopEndMs] = useState(demoSong.durationMs);
  const [isDragging, setIsDragging] = useState(false);
  const [spotifyQuery, setSpotifyQuery] = useState('');
  const [spotifyResults, setSpotifyResults] = useState<SpotifyTrackResult[]>([]);
  const [isSearchingSpotify, setIsSearchingSpotify] = useState(false);

  const barDurationMs = (60_000 / song.tempoBpm) * song.beatsPerBar;
  const noteCount = song.tracks.reduce(
    (total, track) => total + (track.isPercussion ? 0 : track.notes.length),
    0,
  );
  const activeCatalogSong = SONG_CATALOG.find(({ id }) => id === song.id);
  const selectedCatalogId =
    song.id === demoSong.id
      ? demoSong.id
      : activeCatalogSong?.id ?? '';
  const keyboardRange = useMemo<MidiRange>(
    () =>
      autoFit
        ? getAutoFitMidiRange(
            song.tracks.filter(isHandTrack).flatMap((track) => track.notes),
          )
        : FULL_PIANO_RANGE,
    [autoFit, song],
  );
  const isPlaying =
    playerState.phase === 'playing' || playerState.phase === 'count-in';
  const displayPlayer =
    playbackMode === 'spotify' ? spotify : player;
  const safeLoopStartMs = Math.min(
    loopStartMs,
    Math.max(0, song.durationMs - 1),
  );
  const safeLoopEndMs = Math.max(
    safeLoopStartMs + 1,
    Math.min(loopEndMs, song.durationMs),
  );

  useEffect(() => player.subscribe(setPlayerState), [player]);
  useEffect(
    () => () => {
      void player.dispose().catch((error: unknown) => {
        console.error('Unable to close practice audio context.', error);
      });
    },
    [player],
  );
  useEffect(() => player.setLoop(safeLoopStartMs, safeLoopEndMs, loopEnabled), [
    loopEnabled,
    player,
    safeLoopEndMs,
    safeLoopStartMs,
  ]);
  useEffect(() => {
    setLoopStartMs(0);
    setLoopEndMs(song.durationMs);
    setLoopEnabled(false);
    setLeftMuted(false);
    setRightMuted(false);
    setBackingMuted(false);
    setPianoMuted(false);
    setActiveNotes([]);
  }, [song.id, song.durationMs]);
  useEffect(() => spotify.subscribe(setSpotifyState), [spotify]);
  useEffect(() => {
    let active = true;
    void spotify.completeAuthRedirect().catch((error: unknown) => {
      if (active) {
        setSpotifyError(errorMessage(error));
      }
    });
    return () => {
      active = false;
    };
  }, [spotify]);
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && focusMode) {
        setFocusMode(false);
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName))
      ) {
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        void togglePlayback().catch((error: unknown) =>
          setSpotifyError(errorMessage(error)),
        );
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const now =
          playbackMode === 'practice'
            ? player.getTimeMs()
            : spotify.advanceFrame().timeMs;
        const nextPosition = Math.max(
          0,
          Math.min(
            song.durationMs,
            now + (event.key === 'ArrowLeft' ? -barDurationMs : barDurationMs),
          ),
        );
        if (playbackMode === 'practice') {
          player.seek(nextPosition);
        } else {
          void spotify.seek(nextPosition).catch((error: unknown) =>
            setSpotifyError(errorMessage(error)),
          );
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  async function togglePlayback(): Promise<void> {
    if (playbackMode === 'practice') {
      if (isPlaying) {
        player.pause();
      } else {
        setFocusMode(true);
        await player.play();
      }
      return;
    }
    if (!spotifyState.isReady) {
      await spotify.connect();
    } else if (spotifyState.currentTrack) {
      if (!spotifyState.isPlaying) {
        setFocusMode(true);
      }
      await spotify.togglePlayback();
    }
  }

  function setLoopStartAtPlayhead(): void {
    const currentBar = Math.floor(player.getTimeMs() / barDurationMs);
    const nextStart = Math.min(
      currentBar * barDurationMs,
      Math.max(0, song.durationMs - 1),
    );
    if (nextStart >= loopEndMs) {
      setLoopEndMs(song.durationMs);
    }
    setLoopStartMs(nextStart);
  }

  function setLoopEndAtPlayhead(): void {
    const currentBar = Math.floor(player.getTimeMs() / barDurationMs);
    setLoopEndMs(
      Math.min(
        song.durationMs,
        Math.max((currentBar + 1) * barDurationMs, loopStartMs + 1),
      ),
    );
  }

  function changeTrackRole(trackId: string, role: TrackRole): void {
    setSong((current) => ({
      ...current,
      tracks: current.tracks.map((track) =>
        track.id === trackId && !track.isPercussion
          ? { ...track, role }
          : track,
      ),
    }));
  }

  async function importFile(file: File | undefined): Promise<void> {
    if (!file) {
      return;
    }
    setMidiError(null);
    try {
      const importedSong = await parseMidiFile(file);
      setSong(importedSong);
    } catch (error) {
      setMidiError(errorMessage(error));
    }
  }

  async function loadCatalogSong(songId: string): Promise<void> {
    if (songId === demoSong.id) {
      setMidiError(null);
      setSong(demoSong);
      return;
    }
    const catalogSong = SONG_CATALOG.find(({ id }) => id === songId);
    if (!catalogSong) {
      return;
    }

    setMidiError(null);
    setCatalogLoadingId(songId);
    try {
      const response = await fetch(catalogSong.fileUrl);
      if (!response.ok) {
        throw new Error(`Could not load catalog MIDI (${response.status}).`);
      }
      const file = new File([await response.arrayBuffer()], catalogSong.fileName, {
        type: 'audio/midi',
      });
      const parsedSong = await parseMidiFile(file);
      setSong({
        ...parsedSong,
        id: catalogSong.id,
        title: catalogSong.title,
        artist: catalogSong.composer,
      });
    } catch (error) {
      setMidiError(errorMessage(error));
    } finally {
      setCatalogLoadingId(null);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setIsDragging(false);
    void importFile(event.dataTransfer.files[0]);
  }

  async function connectSpotify(): Promise<void> {
    setSpotifyError(null);
    try {
      await spotify.connect();
    } catch (error) {
      setSpotifyError(errorMessage(error));
    }
  }

  async function searchSpotify(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSpotifyError(null);
    setIsSearchingSpotify(true);
    try {
      setSpotifyResults(await spotify.searchTracks(spotifyQuery));
    } catch (error) {
      setSpotifyError(errorMessage(error));
    } finally {
      setIsSearchingSpotify(false);
    }
  }

  async function browseSavedSpotifyTracks(): Promise<void> {
    setSpotifyError(null);
    setIsSearchingSpotify(true);
    try {
      setSpotifyResults(await spotify.getSavedTracks());
    } catch (error) {
      setSpotifyError(errorMessage(error));
    } finally {
      setIsSearchingSpotify(false);
    }
  }

  async function playSpotifyTrack(track: SpotifyTrackResult): Promise<void> {
    setSpotifyError(null);
    try {
      if (!spotifyState.isReady) {
        await spotify.connect();
        setSpotifyError('Spotify is connecting. Select the track again when the device is ready.');
        return;
      }
      await spotify.playTrack(track.uri);
      setFocusMode(true);
    } catch (error) {
      setSpotifyError(errorMessage(error));
    }
  }

  return (
    <main
      className={`flex flex-col bg-slate-950 text-slate-100 ${
        focusMode
          ? 'h-[100dvh] overflow-hidden'
          : 'min-h-screen gap-2 px-3 py-2 sm:px-6 sm:py-5'
      }`}
    >
      <header
        className={`mx-auto w-full max-w-[1500px] ${
          focusMode ? 'hidden' : ''
        }`}
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
              Piano Tutor · Step 4
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">
              {song.title}
            </h1>
          </div>
          <p className="rounded-full border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-300">
            {song.tempoBpm} BPM <span className="px-1 text-slate-600">·</span>
            {song.artist}
          </p>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-700 bg-slate-900 p-1">
            <ModeButton
              active={playbackMode === 'practice'}
              onClick={() => {
                if (spotifyState.isPlaying) {
                  void spotify.togglePlayback().catch((error: unknown) =>
                    setSpotifyError(errorMessage(error)),
                  );
                }
                setPlaybackMode('practice');
              }}
            >
              Practice
            </ModeButton>
            <ModeButton
              active={playbackMode === 'spotify'}
              onClick={() => {
                if (isPlaying) {
                  player.pause();
                }
                setPlaybackMode('spotify');
              }}
            >
              Spotify Reference
            </ModeButton>
          </div>
          <ControlButton
            pressed={focusMode}
            onClick={() => setFocusMode(true)}
            label="Focus View"
            tone="cyan"
          />
          {playbackMode === 'practice' ? (
            <>
              <button
                type="button"
                onClick={() => void togglePlayback()}
                disabled={playerState.isLoading}
                className="min-h-10 min-w-24 rounded-xl border border-emerald-500 bg-emerald-600 px-3 py-2 text-sm font-black text-white shadow-[0_3px_0_#047857] hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 disabled:cursor-wait disabled:opacity-70"
              >
                {playerState.isLoading
                  ? 'Loading piano…'
                  : playerState.phase === 'count-in'
                    ? `Count-in ${playerState.countInNumber ?? 3}`
                    : isPlaying
                      ? 'Pause'
                      : playerState.phase === 'paused'
                        ? 'Resume'
                        : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => player.stop()}
                className="min-h-10 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Stop
              </button>
              <label className="flex min-h-10 min-w-0 basis-[180px] flex-1 items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 px-2 py-2 sm:max-w-xs">
                <span className="whitespace-nowrap text-xs font-bold">Speed</span>
                <input
                  aria-label="Practice speed"
                  type="range"
                  min="0.25"
                  max="1"
                  step="0.05"
                  value={playbackRate}
                  onChange={(event) => {
                    const nextRate = Number(event.currentTarget.value);
                    setPlaybackRate(nextRate);
                    player.setPlaybackRate(nextRate);
                  }}
                  className="min-w-16 flex-1 accent-cyan-400"
                />
                <output className="w-10 text-right text-sm font-bold text-cyan-200">
                  {playbackRate.toFixed(2)}×
                </output>
              </label>
              {playerState.isLoading && playerState.loadProgress && (
                <span className="text-sm text-slate-300" role="status">
                  Loading samples {playerState.loadProgress.loaded}/
                  {playerState.loadProgress.total}
                </span>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void togglePlayback().catch((error: unknown) => setSpotifyError(errorMessage(error)))}
                className="min-h-10 rounded-xl border border-emerald-500 bg-emerald-600 px-4 py-2 text-sm font-black text-white hover:bg-emerald-500"
              >
                {spotifyState.isPlaying ? 'Pause Spotify' : 'Play Spotify'}
              </button>
              <span className="text-sm text-slate-300" role="status">
                {spotifyState.currentTrack ?? 'Connect Spotify and choose a reference track'}
              </span>
            </>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <ControlButton
            pressed={autoFit}
            onClick={() => setAutoFit((value) => !value)}
            label={autoFit ? 'Auto-Fit: On' : 'Full 88 Keys'}
            tone="cyan"
          />
          <ControlButton
            pressed={showNoteNames}
            onClick={() => setShowNoteNames((value) => !value)}
            label={`Note Names: ${showNoteNames ? 'On' : 'Off'}`}
          />
          {playbackMode === 'practice' && (
            <>
              <ControlButton
                pressed={loopEnabled}
                onClick={() => setLoopEnabled((value) => !value)}
                label={`Loop A/B: ${loopEnabled ? 'On' : 'Off'}`}
                tone="amber"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={setLoopStartAtPlayhead}
                  className="min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs font-bold hover:bg-slate-800"
                  aria-label={`Set loop A at playhead, currently bar ${Math.floor(safeLoopStartMs / barDurationMs) + 1}`}
                >
                  A · Bar {Math.floor(safeLoopStartMs / barDurationMs) + 1}
                </button>
                <button
                  type="button"
                  onClick={setLoopEndAtPlayhead}
                  className="min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs font-bold hover:bg-slate-800"
                  aria-label={`Set loop B after bar ${Math.ceil(safeLoopEndMs / barDurationMs)}`}
                >
                  B · Bar {Math.ceil(safeLoopEndMs / barDurationMs)}
                </button>
              </div>
            </>
          )}
        </div>
        {playbackMode === 'practice' ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <ControlButton
              pressed={leftMuted}
              onClick={() => {
                const nextMuted = !leftMuted;
                setLeftMuted(nextMuted);
                player.setHandMuted('left', nextMuted);
              }}
              label={`Left Audio: ${leftMuted ? 'Muted' : 'On'}`}
              tone="cyan"
            />
            <ControlButton
              pressed={rightMuted}
              onClick={() => {
                const nextMuted = !rightMuted;
                setRightMuted(nextMuted);
                player.setHandMuted('right', nextMuted);
              }}
              label={`Right Audio: ${rightMuted ? 'Muted' : 'On'}`}
              tone="orange"
            />
            <ControlButton
              pressed={backingMuted}
              onClick={() => {
                const nextMuted = !backingMuted;
                setBackingMuted(nextMuted);
                player.setBackingMuted(nextMuted);
              }}
              label={`Backing: ${backingMuted ? 'Muted' : 'On'}`}
            />
            <ControlButton
              pressed={pianoMuted}
              onClick={() => {
                const nextMuted = !pianoMuted;
                setPianoMuted(nextMuted);
                player.setPianoMuted(nextMuted);
              }}
              label={`Practice Piano: ${pianoMuted ? 'Muted' : 'On'}`}
            />
          </div>
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <RangeControl
              label="A/V offset"
              min={-500}
              max={500}
              step={10}
              value={latencyOffset}
              suffix="ms"
              onChange={(value) => {
                setLatencyOffset(value);
                spotify.setLatencyOffsetMs(value);
              }}
            />
            <RangeControl
              label="Fall speed"
              min={50}
              max={300}
              step={5}
              value={fallSpeed}
              suffix="px/s"
              onChange={setFallSpeed}
            />
          </div>
        )}

        <div
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            ) {
              setIsDragging(false);
            }
          }}
          onDrop={handleDrop}
          className={`mt-2 rounded-xl border border-dashed px-3 py-2 transition-colors ${
            isDragging
              ? 'border-cyan-300 bg-cyan-950/60'
              : 'border-slate-700 bg-slate-900/70'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-300">
              Drop a <strong>.mid</strong> or <strong>.midi</strong> file here to load its tracks.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-sm font-bold">
                Catalog
                <select
                  aria-label="Practice song catalog"
                  value={selectedCatalogId}
                  disabled={catalogLoadingId !== null}
                  onChange={(event) =>
                    void loadCatalogSong(event.currentTarget.value)
                  }
                  className="max-w-64 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
                >
                  <option value="">Select a practice song</option>
                  <option value={demoSong.id}>{demoSong.title} · Demo</option>
                  {SONG_CATALOG.map((catalogSong) => (
                    <option key={catalogSong.id} value={catalogSong.id}>
                      {catalogSong.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-bold hover:bg-slate-700">
                Choose MIDI
                <input
                  type="file"
                  accept=".mid,.midi,audio/midi,audio/x-midi"
                  className="sr-only"
                  onChange={(event) => {
                    void importFile(event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              {catalogLoadingId && (
                <span className="text-xs text-cyan-200" role="status">
                  Loading song…
                </span>
              )}
            </div>
          </div>
          {midiError && (
            <p role="alert" className="mt-2 text-sm text-red-300">
              Song load failed: {midiError}
            </p>
          )}
          {activeCatalogSong && (
            <p className="mt-2 text-xs text-slate-400">
              Source:{' '}
              <a
                href={activeCatalogSong.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-cyan-300 underline underline-offset-2"
              >
                {activeCatalogSong.sourceTitle}
              </a>
            </p>
          )}
          {song.id !== demoSong.id && (
            <button
              type="button"
              onClick={() => setSong(demoSong)}
              className="mt-2 text-xs font-bold text-cyan-300 underline underline-offset-2"
            >
              Restore built-in demo
            </button>
          )}
        </div>

        {song.id !== demoSong.id && (
          <section
            aria-label="MIDI track mixer"
            className="mt-2 grid gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            {song.tracks.map((track) => (
              <label
                key={track.id}
                className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">
                    {track.name}
                  </span>
                  <span className="block truncate text-xs text-slate-400">
                    {track.instrumentName} · {track.notes.length} notes
                    {track.channel !== null ? ` · Ch ${track.channel + 1}` : ''}
                    {track.isPercussion ? ' · Percussion ignored' : ''}
                  </span>
                </span>
                <select
                  aria-label={`Assignment for ${track.name}`}
                  value={track.isPercussion ? 'muted' : track.role}
                  disabled={track.isPercussion}
                  onChange={(event) =>
                    changeTrackRole(track.id, event.currentTarget.value as TrackRole)
                  }
                  className="max-w-40 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs font-bold text-slate-100 disabled:opacity-60"
                >
                  {(Object.keys(ROLE_LABELS) as TrackRole[]).map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </section>
        )}

        {playbackMode === 'spotify' && (
          <section className="mt-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-slate-300">
                Original tracks play through Spotify; the MIDI timeline stays the visual guide.
                Spotify Premium is required for Web Playback.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void connectSpotify()}
                  className="rounded-lg border border-emerald-700 bg-emerald-950 px-3 py-1.5 text-sm font-bold text-emerald-100 hover:bg-emerald-900"
                >
                  {spotifyState.isReady ? 'Spotify Connected' : 'Connect Spotify'}
                </button>
                {spotifyState.isConnected && (
                  <button
                    type="button"
                    onClick={() => spotify.disconnect()}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm font-bold hover:bg-slate-700"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </div>
            <form
              onSubmit={(event) => void searchSpotify(event)}
              className="mt-3 flex gap-2"
            >
              <input
                value={spotifyQuery}
                onChange={(event) => setSpotifyQuery(event.currentTarget.value)}
                placeholder="Search Spotify tracks"
                aria-label="Search Spotify tracks"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={isSearchingSpotify || !spotifyQuery.trim()}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-bold hover:bg-slate-700 disabled:opacity-50"
              >
                {isSearchingSpotify ? 'Searching…' : 'Search'}
              </button>
              <button
                type="button"
                onClick={() => void browseSavedSpotifyTracks()}
                disabled={isSearchingSpotify}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-bold hover:bg-slate-700 disabled:opacity-50"
              >
                My Saved Tracks
              </button>
            </form>
            {spotifyResults.length > 0 && (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {spotifyResults.map((track) => (
                  <li key={track.id}>
                    <button
                      type="button"
                      onClick={() => void playSpotifyTrack(track)}
                      className="flex w-full items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 p-2 text-left hover:border-emerald-700"
                    >
                      {track.albumImage ? (
                        <img
                          src={track.albumImage}
                          alt=""
                          className="h-10 w-10 rounded object-cover"
                        />
                      ) : (
                        <span className="h-10 w-10 rounded bg-slate-800" />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold">
                          {track.name}
                        </span>
                        <span className="block truncate text-xs text-slate-400">
                          {track.artists.join(', ')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {(spotifyError || spotifyState.error) && (
              <p role="alert" className="mt-2 text-sm text-red-300">
                Spotify: {spotifyError ?? spotifyState.error}
              </p>
            )}
          </section>
        )}

        {playerState.error && playbackMode === 'practice' && (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-red-800 bg-red-950 px-4 py-2 text-sm text-red-200"
          >
            Piano audio could not start: {playerState.error}
          </p>
        )}
        {canvasError && (
          <p
            role="alert"
            className="mt-2 rounded-lg border border-red-800 bg-red-950 px-4 py-2 text-sm text-red-200"
          >
            Falling notes are unavailable: {canvasError}
          </p>
        )}
      </header>

      {focusMode && (
        <div className="fixed right-3 top-3 z-50 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void togglePlayback().catch((error: unknown) =>
              setSpotifyError(errorMessage(error)),
            )}
            className="min-h-11 min-w-24 rounded-xl border border-emerald-400 bg-emerald-700/95 px-4 py-2 text-sm font-black text-white shadow-lg backdrop-blur hover:bg-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {playbackMode === 'practice'
              ? isPlaying
                ? 'Pause'
                : playerState.phase === 'paused'
                  ? 'Resume'
                  : 'Play'
              : spotifyState.isPlaying
                ? 'Pause'
                : spotifyState.currentTrack
                  ? 'Resume'
                  : 'Connect'}
          </button>
          <button
            type="button"
            onClick={() => setFocusMode(false)}
            aria-label="Show menus (Escape)"
            className="min-h-11 rounded-xl border border-slate-500 bg-slate-900/90 px-3 py-2 text-sm font-bold text-white shadow-lg backdrop-blur hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Show menus
          </button>
        </div>
      )}

      <section
        aria-label="Falling notes and piano keyboard"
        className={
          focusMode
            ? 'flex min-h-0 w-full flex-1'
            : 'mx-auto mt-auto w-full max-w-[1500px]'
        }
      >
        {!focusMode && (
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>
              {noteCount} notes · {keyboardRange.min}–{keyboardRange.max} MIDI
            </span>
            <span>
              {playbackMode === 'practice'
                ? 'Salamander Grand Piano · 3-second count-in'
                : 'Spotify reference · full-speed audio'}
            </span>
          </div>
        )}
        <div
          className={
            focusMode
              ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-950'
              : 'overflow-hidden rounded-xl border border-slate-700 bg-slate-950'
          }
        >
          <PianoRollCanvas
            song={song}
            range={keyboardRange}
            player={displayPlayer}
            pixelsPerSecond={fallSpeed}
            focusMode={focusMode}
            showNoteNames={showNoteNames}
            onActiveNotesChange={setActiveNotes}
            onCanvasError={setCanvasError}
          />
          <PianoKeyboard
            range={keyboardRange}
            activeNotes={activeNotes}
            focusMode={focusMode}
            showNoteNames={showNoteNames}
          />
        </div>
        {!focusMode && (
          <>
            <div className="mt-2 flex justify-between text-xs text-slate-500">
              <span>{getPianoNoteName(keyboardRange.min)}</span>
              <span>A0 · 88 keys · C8</span>
              <span>{getPianoNoteName(keyboardRange.max)}</span>
            </div>
            <p className="mt-1 text-center text-xs text-slate-500">
              Space: play/pause · ←/→: jump one bar
            </p>
          </>
        )}
      </section>
    </main>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-lg px-3 py-1.5 text-sm font-bold ${
        active ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

function RangeControl({
  label,
  min,
  max,
  step,
  value,
  suffix,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  suffix: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex min-h-9 min-w-[210px] flex-1 items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5">
      <span className="whitespace-nowrap text-xs font-bold">{label}</span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        className="min-w-16 flex-1 accent-cyan-400"
      />
      <output className="w-14 text-right text-xs font-bold text-cyan-200">
        {value}{suffix}
      </output>
    </label>
  );
}

interface ControlButtonProps {
  pressed: boolean;
  onClick: () => void;
  label: string;
  tone?: 'cyan' | 'amber' | 'orange';
}

function ControlButton({
  pressed,
  onClick,
  label,
  tone,
}: ControlButtonProps) {
  const colors = {
    cyan: 'border-cyan-800 bg-cyan-950 text-cyan-100 hover:bg-cyan-900',
    amber: 'border-amber-800 bg-amber-950 text-amber-100 hover:bg-amber-900',
    orange: 'border-orange-800 bg-orange-950 text-orange-100 hover:bg-orange-900',
  };
  const colorClass = tone
    ? colors[tone]
    : 'border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800';

  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-9 rounded-lg border px-2.5 py-1.5 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${colorClass}`}
    >
      {label}
    </button>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
