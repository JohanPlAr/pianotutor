import { useEffect, useMemo, useRef, useState } from 'react';
import type { TrackRole } from '../domain/song';
import {
  getPianoKeyLayout,
  getPianoNoteName,
  type MidiRange,
} from '../piano/keyboardGeometry';

export interface ActivePianoNote {
  midi: number;
  hand: Extract<TrackRole, 'left' | 'right'>;
}

interface PianoKeyboardProps {
  range: MidiRange;
  activeNotes: readonly ActivePianoNote[];
  focusMode: boolean;
  showNoteNames: boolean;
}

const HAND_ACCENTS = {
  left: {
    edge: '#22d3ee',
    core: 'rgb(165 243 252 / 100%)',
    glow: 'rgb(34 211 238 / 100%)',
    wash: 'rgb(34 211 238 / 22%)',
  },
  right: {
    edge: '#fb923c',
    core: 'rgb(255 237 213 / 100%)',
    glow: 'rgb(251 146 60 / 100%)',
    wash: 'rgb(251 146 60 / 22%)',
  },
} as const;

const KEY_SURFACES = {
  white: {
    background:
      'linear-gradient(180deg, #fffefa 0%, #faf9f4 74%, #e7e5df 100%)',
    borderColor: '#cbd0d5',
    boxShadow:
      'inset 1px 0 0 rgb(255 255 255 / 90%), inset -1px 0 0 rgb(148 163 184 / 30%), inset 0 -8px 10px rgb(15 23 42 / 7%), 0 2px 0 #9ca3af',
  },
  black: {
    background:
      'linear-gradient(90deg, #050505 0%, #222 28%, #101010 72%, #030303 100%)',
    borderColor: '#050505',
    boxShadow:
      'inset 1px 0 0 rgb(255 255 255 / 10%), inset -1px 0 0 rgb(0 0 0 / 80%), inset 0 3px 4px rgb(255 255 255 / 10%), 0 5px 0 #030303, 0 7px 8px rgb(0 0 0 / 55%)',
  },
} as const;

export function PianoKeyboard({
  range,
  activeNotes,
  focusMode,
  showNoteNames,
}: PianoKeyboardProps) {
  const keyboardRef = useRef<HTMLDivElement>(null);
  const [keyboardWidth, setKeyboardWidth] = useState(0);
  const keyLayout = useMemo(
    () => getPianoKeyLayout(range, keyboardWidth),
    [keyboardWidth, range],
  );
  const activeHandByMidi = useMemo(
    () => new Map(activeNotes.map(({ midi, hand }) => [midi, hand])),
    [activeNotes],
  );

  useEffect(() => {
    const keyboard = keyboardRef.current;
    if (!keyboard) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setKeyboardWidth(entry.contentRect.width);
      }
    });
    observer.observe(keyboard);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={keyboardRef}
      role="group"
      aria-label={`Piano keyboard, MIDI notes ${range.min} through ${range.max}`}
      className={`relative w-full shrink-0 overflow-hidden bg-slate-950 ${
        focusMode
          ? 'h-[clamp(140px,24vh,240px)]'
          : 'h-[clamp(120px,19vh,200px)]'
      }`}
    >
      {keyLayout.map((key) => {
        const hand = activeHandByMidi.get(key.midi);
        const isMiddleC = key.midi === 60;
        const label = getPianoNoteName(key.midi);
        const keySurface = KEY_SURFACES[key.isBlack ? 'black' : 'white'];
        const handAccent = hand ? HAND_ACCENTS[hand] : undefined;

        return (
          <div
            key={key.midi}
            role="img"
            aria-label={`${label}${isMiddleC ? ', Middle C' : ''}${hand ? `, ${hand} hand pressed` : ''}`}
            data-midi={key.midi}
            data-middle-c={isMiddleC || undefined}
            className={`absolute select-none p-0 ${
              key.isBlack
                ? 'top-0 z-20 h-[62%] rounded-b-md border border-slate-950'
                : 'bottom-0 z-10 h-full rounded-b-[5px] border-x border-b border-slate-300'
            } ${hand ? 'translate-y-1' : ''} ${
              isMiddleC ? 'outline outline-2 outline-offset-[-3px] outline-amber-400' : ''
            }`}
            style={{
              left: key.left,
              width: key.width,
              background: handAccent
                ? `linear-gradient(180deg, ${handAccent.wash}, rgb(15 23 42 / 22%)), ${keySurface.background}`
                : keySurface.background,
              borderColor: handAccent?.edge ?? keySurface.borderColor,
              boxShadow: handAccent
                ? `${keySurface.boxShadow}, inset 0 0 0 2px ${handAccent.edge}, inset 0 -12px 12px rgb(15 23 42 / 28%), inset 0 0 12px ${handAccent.wash}, 0 0 6px 1px ${handAccent.glow}`
                : keySurface.boxShadow,
              transform: hand ? 'translateY(4px)' : undefined,
            }}
          >
            {showNoteNames && (
              <span
                className={`pointer-events-none absolute inset-x-0 bottom-2 z-10 overflow-hidden text-center font-bold leading-none ${
                  key.isBlack
                    ? 'text-[8px] text-slate-100 sm:text-[10px]'
                    : 'text-[9px] text-slate-700 sm:text-xs'
                } ${isMiddleC ? '!text-amber-700' : ''}`}
              >
                {label}
              </span>
            )}
          </div>
        );
      })}
      {keyLayout.map((key) => {
        const hand = activeHandByMidi.get(key.midi);
        if (!hand) {
          return null;
        }
        const neon = HAND_ACCENTS[hand];
        return (
          <div
            key={`neon-${key.midi}`}
            aria-hidden="true"
            data-neon-midi={key.midi}
            className={`pointer-events-none absolute border-2 ${
              key.isBlack
                ? 'top-0 z-30 h-[62%] rounded-b-md'
                : 'bottom-0 z-[15] h-full rounded-b-[5px]'
            }`}
            style={{
              left: key.left,
              width: key.width,
              borderColor: neon.core,
              boxShadow: `0 0 3px 1px ${neon.core}, 0 0 8px 2px ${neon.glow}, inset 0 0 6px 1px ${neon.glow}`,
              mixBlendMode: 'screen',
            }}
          />
        );
      })}
    </div>
  );
}
