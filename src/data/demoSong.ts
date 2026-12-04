import type { ChordEvent, NoteEvent, SongTimeline, Track } from '../domain/song';

const TEMPO_BPM = 96;
const BEATS_PER_BAR = 4;
const BEAT_MS = 60_000 / TEMPO_BPM;
const CHORDS = [
  {
    name: 'C',
    bass: 48,
    leftHand: [55, 60, 64, 67],
    melody: [72, 76, 79, 76],
  },
  {
    name: 'G',
    bass: 43,
    leftHand: [50, 59, 62, 67],
    melody: [71, 74, 79, 74],
  },
  {
    name: 'Am',
    bass: 45,
    leftHand: [52, 57, 60, 64],
    melody: [72, 76, 81, 79],
  },
  {
    name: 'F',
    bass: 41,
    leftHand: [48, 53, 57, 60],
    melody: [69, 72, 77, 76],
  },
] as const;

function makeNote(
  id: string,
  midi: number,
  startBeat: number,
  durationBeats: number,
  velocity: number,
): NoteEvent {
  return {
    id,
    midi,
    startMs: startBeat * BEAT_MS,
    durationMs: durationBeats * BEAT_MS,
    velocity,
  };
}

function createDemoTracks(): Track[] {
  const leftNotes: NoteEvent[] = [];
  const rightNotes: NoteEvent[] = [];

  CHORDS.forEach((chord, bar) => {
    const barStartBeat = bar * BEATS_PER_BAR;
    leftNotes.push(
      makeNote(`left-bass-${bar}`, chord.bass, barStartBeat, 3.8, 0.78),
    );
    chord.leftHand.slice(1).forEach((midi, noteIndex) => {
      leftNotes.push(
        makeNote(
          `left-chord-${bar}-1-${noteIndex}`,
          midi,
          barStartBeat,
          1.8,
          0.68,
        ),
        makeNote(
          `left-chord-${bar}-2-${noteIndex}`,
          midi,
          barStartBeat + 2,
          1.8,
          0.62,
        ),
      );
    });

    chord.melody.forEach((midi, beat) => {
      rightNotes.push(
        makeNote(`right-melody-${bar}-${beat}`, midi, barStartBeat + beat, 0.82, 0.8),
      );
    });
  });

  return [
    {
      id: 'demo-left',
      name: 'Left Hand',
      instrumentName: 'Acoustic Grand Piano',
      channel: 0,
      role: 'left',
      isPercussion: false,
      notes: leftNotes,
    },
    {
      id: 'demo-right',
      name: 'Right Hand',
      instrumentName: 'Acoustic Grand Piano',
      channel: 0,
      role: 'right',
      isPercussion: false,
      notes: rightNotes,
    },
  ];
}

function createDemoChords(): ChordEvent[] {
  return CHORDS.map((chord, bar) => ({
    name: chord.name,
    startMs: bar * BEATS_PER_BAR * BEAT_MS,
    durationMs: BEATS_PER_BAR * BEAT_MS,
  }));
}

export function createDemoSong(): SongTimeline {
  const tracks = createDemoTracks();
  return {
    id: 'demo-c-g-am-f',
    title: 'Four-Chord Pop',
    artist: 'Piano Tutor Demo',
    tempoBpm: TEMPO_BPM,
    beatsPerBar: BEATS_PER_BAR,
    durationMs: CHORDS.length * BEATS_PER_BAR * BEAT_MS,
    tracks,
    chords: createDemoChords(),
  };
}

export const demoSong = createDemoSong();
