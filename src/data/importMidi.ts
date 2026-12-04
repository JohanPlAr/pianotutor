import { Midi } from '@tonejs/midi';
import type { ChordEvent, NoteEvent, SongTimeline, Track, TrackRole } from '../domain/song';

const MIDDLE_C_MIDI = 60;
const DEFAULT_TEMPO_BPM = 120;
const DEFAULT_BEATS_PER_BAR = 4;
const PITCH_CLASS_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
];
const TRIADS = [
  { suffix: '', intervals: [0, 4, 7] },
  { suffix: 'm', intervals: [0, 3, 7] },
] as const;

export async function parseMidiFile(file: File): Promise<SongTimeline> {
  if (!/\.(mid|midi)$/i.test(file.name)) {
    throw new Error('Choose a .mid or .midi file.');
  }

  const midi = new Midi(new Uint8Array(await file.arrayBuffer()));
  const tempoBpm = midi.header.tempos[0]?.bpm ?? DEFAULT_TEMPO_BPM;
  const signature = midi.header.timeSignatures[0]?.timeSignature;
  const beatsPerBar =
    signature && signature[1]
      ? Math.max(1, Math.round((signature[0] * 4) / signature[1]))
      : DEFAULT_BEATS_PER_BAR;

  const tracks = midi.tracks.map((midiTrack, trackIndex) => {
    const channel = midiTrack.channel;
    const isPercussion = channel === 9 || midiTrack.instrument.percussion;
    const id = `midi-track-${trackIndex + 1}`;
    const notes: NoteEvent[] = midiTrack.notes.map((note, noteIndex) => ({
      id: `${id}-note-${noteIndex + 1}`,
      midi: note.midi,
      startMs: note.time * 1000,
      durationMs: note.duration * 1000,
      velocity: note.velocity,
    }));
    const instrumentName = midiTrack.instrument.name || 'Unknown Instrument';
    const name = midiTrack.name.trim() || `Track ${trackIndex + 1}`;

    return {
      id,
      name,
      instrumentName,
      channel,
      role: inferTrackRole(name, instrumentName, notes, isPercussion),
      isPercussion,
      notes,
    } satisfies Track;
  });

  const nonPercussionTracks = tracks.filter((track) => !track.isPercussion);
  const isOnePianoTrack =
    nonPercussionTracks.length === 1 &&
    /piano|keyboard|keys/i.test(
      `${nonPercussionTracks[0].name} ${nonPercussionTracks[0].instrumentName}`,
    );
  const normalizedTracks = isOnePianoTrack
    ? tracks.flatMap((track) =>
        track === nonPercussionTracks[0]
          ? splitPianoTrackAtMiddleC(track)
          : [track],
      )
    : tracks;

  const durationMs = Math.max(
    midi.duration * 1000,
    ...normalizedTracks.flatMap((track) =>
      track.notes.map((note) => note.startMs + note.durationMs),
    ),
    1000,
  );
  const chords = detectChords(normalizedTracks, tempoBpm, beatsPerBar, durationMs);

  return {
    id: `midi-${crypto.randomUUID()}`,
    title: midi.name || file.name.replace(/\.(mid|midi)$/i, ''),
    artist: 'MIDI Import',
    tempoBpm,
    beatsPerBar,
    durationMs,
    tracks: normalizedTracks,
    chords,
  };
}

function inferTrackRole(
  name: string,
  instrumentName: string,
  notes: readonly NoteEvent[],
  isPercussion: boolean,
): TrackRole {
  if (isPercussion || notes.length === 0) {
    return 'muted';
  }
  const description = `${name} ${instrumentName}`.toLowerCase();
  const averagePitch =
    notes.reduce((sum, note) => sum + note.midi, 0) / notes.length;

  if (/\b(bass|cello|contrabass|tuba|low)\b/.test(description)) {
    return 'left';
  }
  if (/\b(melody|lead|solo|vocal|voice)\b/.test(description)) {
    return 'right';
  }
  if (/piano|keyboard|\bkeys\b/.test(description)) {
    return averagePitch < MIDDLE_C_MIDI ? 'left' : 'right';
  }
  if (averagePitch < 52) {
    return 'left';
  }
  if (averagePitch >= 67) {
    return 'right';
  }
  return 'backing';
}

function splitPianoTrackAtMiddleC(track: Track): Track[] {
  return [
    {
      ...track,
      id: `${track.id}-left`,
      name: `${track.name} · Left Hand`,
      role: 'left',
      notes: track.notes.filter((note) => note.midi < MIDDLE_C_MIDI),
    },
    {
      ...track,
      id: `${track.id}-right`,
      name: `${track.name} · Right Hand`,
      role: 'right',
      notes: track.notes.filter((note) => note.midi >= MIDDLE_C_MIDI),
    },
  ];
}

function detectChords(
  tracks: readonly Track[],
  tempoBpm: number,
  beatsPerBar: number,
  durationMs: number,
): ChordEvent[] {
  const measureMs = (60_000 / tempoBpm) * beatsPerBar;
  const chordEvents: ChordEvent[] = [];

  for (let startMs = 0; startMs < durationMs; startMs += measureMs) {
    const endMs = Math.min(durationMs, startMs + measureMs);
    const pitchClasses = new Set<number>();
    for (const track of tracks) {
      if (track.isPercussion) {
        continue;
      }
      for (const note of track.notes) {
        if (note.startMs >= startMs && note.startMs < endMs) {
          pitchClasses.add(note.midi % 12);
        }
      }
    }

    const chordName = findTriadName(pitchClasses);
    if (!chordName) {
      continue;
    }
    const previous = chordEvents[chordEvents.length - 1];
    if (previous?.name === chordName && previous.startMs + previous.durationMs === startMs) {
      previous.durationMs += endMs - startMs;
    } else {
      chordEvents.push({ name: chordName, startMs, durationMs: endMs - startMs });
    }
  }
  return chordEvents;
}

function findTriadName(pitchClasses: ReadonlySet<number>): string | undefined {
  if (pitchClasses.size < 3) {
    return undefined;
  }
  let bestName: string | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let root = 0; root < 12; root += 1) {
    for (const triad of TRIADS) {
      const expected = triad.intervals.map((interval) => (root + interval) % 12);
      const matched = expected.filter((pitchClass) => pitchClasses.has(pitchClass)).length;
      if (matched < 3) {
        continue;
      }
      const extras = pitchClasses.size - matched;
      const score = matched - extras * 0.75;
      if (score > bestScore) {
        bestScore = score;
        bestName = `${PITCH_CLASS_NAMES[root]}${triad.suffix}`;
      }
    }
  }
  return bestScore >= 1.5 ? bestName : undefined;
}
