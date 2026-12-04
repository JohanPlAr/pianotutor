export type TrackRole = 'right' | 'left' | 'backing' | 'muted';

export interface NoteEvent {
  id: string;
  midi: number;
  startMs: number;
  durationMs: number;
  velocity: number;
}

export interface Track {
  id: string;
  name: string;
  instrumentName: string;
  channel: number | null;
  role: TrackRole;
  isPercussion: boolean;
  notes: NoteEvent[];
}

export interface ChordEvent {
  name: string;
  startMs: number;
  durationMs: number;
}

export interface SongTimeline {
  id: string;
  title: string;
  artist: string;
  tempoBpm: number;
  beatsPerBar: number;
  durationMs: number;
  tracks: Track[];
  chords: ChordEvent[];
}
