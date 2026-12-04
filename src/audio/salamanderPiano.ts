import type { SmplrPreset } from 'smplr';

const SALAMANDER_ROOTS = [
  { midi: 21, sample: 'A0' },
  { midi: 24, sample: 'C1' },
  { midi: 27, sample: 'Ds1' },
  { midi: 30, sample: 'Fs1' },
  { midi: 33, sample: 'A1' },
  { midi: 36, sample: 'C2' },
  { midi: 39, sample: 'Ds2' },
  { midi: 42, sample: 'Fs2' },
  { midi: 45, sample: 'A2' },
  { midi: 48, sample: 'C3' },
  { midi: 51, sample: 'Ds3' },
  { midi: 54, sample: 'Fs3' },
  { midi: 57, sample: 'A3' },
  { midi: 60, sample: 'C4' },
  { midi: 63, sample: 'Ds4' },
  { midi: 66, sample: 'Fs4' },
  { midi: 69, sample: 'A4' },
  { midi: 72, sample: 'C5' },
  { midi: 75, sample: 'Ds5' },
  { midi: 78, sample: 'Fs5' },
  { midi: 81, sample: 'A5' },
  { midi: 84, sample: 'C6' },
  { midi: 87, sample: 'Ds6' },
  { midi: 90, sample: 'Fs6' },
  { midi: 93, sample: 'A6' },
  { midi: 96, sample: 'C7' },
  { midi: 99, sample: 'Ds7' },
  { midi: 102, sample: 'Fs7' },
  { midi: 105, sample: 'A7' },
  { midi: 108, sample: 'C8' },
] as const;

export const SALAMANDER_PIANO_PRESET: SmplrPreset = {
  meta: {
    name: 'Salamander Grand Piano',
    description: 'Salamander Grand Piano samples hosted by Tone.js.',
    source: 'https://tonejs.github.io/audio/salamander/',
    tags: ['piano', 'acoustic', 'grand'],
  },
  samples: {
    baseUrl: 'https://tonejs.github.io/audio/salamander/',
    formats: ['mp3'],
  },
  groups: [
    {
      label: 'Salamander Grand Piano',
      regions: SALAMANDER_ROOTS.map((root, index) => {
        const previous = SALAMANDER_ROOTS[index - 1];
        const next = SALAMANDER_ROOTS[index + 1];
        const low = previous
          ? Math.floor((previous.midi + root.midi) / 2) + 1
          : root.midi;
        const high = next
          ? Math.floor((root.midi + next.midi) / 2)
          : root.midi;

        return {
          sample: root.sample,
          pitch: root.midi,
          keyRange: [low, high],
        };
      }),
    },
  ],
};
