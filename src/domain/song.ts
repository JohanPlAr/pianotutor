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

export type HandTrack = Track & {
  role: Extract<TrackRole, 'left' | 'right'>;
};

export function isHandTrack(track: Track): track is HandTrack {
  return (
    !track.isPercussion && (track.role === 'left' || track.role === 'right')
  );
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
