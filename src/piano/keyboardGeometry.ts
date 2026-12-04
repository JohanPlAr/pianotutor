import type { NoteEvent } from '../domain/song';

export const PIANO_MIN_MIDI = 21;
export const PIANO_MAX_MIDI = 108;
export const FULL_PIANO_RANGE: MidiRange = {
  min: PIANO_MIN_MIDI,
  max: PIANO_MAX_MIDI,
};

const WHITE_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);
const NOTE_NAMES = [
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

export interface MidiRange {
  min: number;
  max: number;
}

export interface PianoKeyLayout {
  midi: number;
  isBlack: boolean;
  left: number;
  width: number;
  center: number;
}

export function isWhitePianoKey(midi: number): boolean {
  return WHITE_PITCH_CLASSES.has(midi % 12);
}

export function getPianoNoteName(midi: number): string {
  const pitchClass = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[pitchClass]}${octave}`;
}

export function getAutoFitMidiRange(
  notes: readonly Pick<NoteEvent, 'midi'>[],
  padding = 2,
): MidiRange {
  const validNotes = notes
    .map(({ midi }) => midi)
    .filter(
      (midi) =>
        Number.isInteger(midi) &&
        midi >= PIANO_MIN_MIDI &&
        midi <= PIANO_MAX_MIDI,
    );

  if (validNotes.length === 0) {
    return FULL_PIANO_RANGE;
  }

  const safePadding = Number.isFinite(padding) ? Math.max(0, Math.floor(padding)) : 2;
  let lowestMidi = PIANO_MAX_MIDI;
  let highestMidi = PIANO_MIN_MIDI;
  for (const midi of validNotes) {
    lowestMidi = Math.min(lowestMidi, midi);
    highestMidi = Math.max(highestMidi, midi);
  }

  let min = Math.max(PIANO_MIN_MIDI, lowestMidi - safePadding);
  let max = Math.min(PIANO_MAX_MIDI, highestMidi + safePadding);

  while (min > PIANO_MIN_MIDI && !isWhitePianoKey(min)) {
    min -= 1;
  }
  while (max < PIANO_MAX_MIDI && !isWhitePianoKey(max)) {
    max += 1;
  }

  return { min, max };
}

export function getPianoKeyLayout(
  range: MidiRange,
  width: number,
  blackKeyWidthRatio = 0.62,
): PianoKeyLayout[] {
  if (!Number.isFinite(width) || width <= 0) {
    return [];
  }
  if (
    !Number.isInteger(range.min) ||
    !Number.isInteger(range.max) ||
    range.min < PIANO_MIN_MIDI ||
    range.max > PIANO_MAX_MIDI ||
    range.min > range.max
  ) {
    throw new RangeError('Piano range must be an inclusive MIDI range from 21 to 108.');
  }

  const visibleMidis = Array.from(
    { length: range.max - range.min + 1 },
    (_, index) => range.min + index,
  );
  const whiteKeyCount = visibleMidis.filter(isWhitePianoKey).length;
  if (whiteKeyCount === 0) {
    throw new RangeError('Piano range must include at least one white key.');
  }

  const whiteKeyWidth = width / whiteKeyCount;
  const blackKeyWidth =
    whiteKeyWidth * Math.max(0.1, Math.min(0.9, blackKeyWidthRatio));
  let whiteKeysBefore = 0;

  return visibleMidis.map((midi) => {
    const isBlack = !isWhitePianoKey(midi);
    if (isBlack) {
      const center = whiteKeysBefore * whiteKeyWidth;
      return {
        midi,
        isBlack,
        left: center - blackKeyWidth / 2,
        width: blackKeyWidth,
        center,
      };
    }

    const left = whiteKeysBefore * whiteKeyWidth;
    whiteKeysBefore += 1;
    return {
      midi,
      isBlack,
      left,
      width: whiteKeyWidth,
      center: left + whiteKeyWidth / 2,
    };
  });
}

export function getMidiXCoordinate(
  midi: number,
  width: number,
  range: MidiRange,
): number | undefined {
  return getPianoKeyLayout(range, width).find((key) => key.midi === midi)?.center;
}

export function getMidiKeyBounds(
  midi: number,
  width: number,
  range: MidiRange,
): Pick<PianoKeyLayout, 'left' | 'width'> | undefined {
  const key = getPianoKeyLayout(range, width).find((item) => item.midi === midi);
  return key ? { left: key.left, width: key.width } : undefined;
}
