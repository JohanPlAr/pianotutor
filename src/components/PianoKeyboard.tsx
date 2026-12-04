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
  showNoteNames: boolean;
}

const HAND_STYLES = {
  left: {
    white: {
      background: 'linear-gradient(180deg, #67e8f9 0%, #06b6d4 72%, #0891b2 100%)',
      boxShadow:
        'inset 0 5px 9px rgb(8 47 73 / 48%), inset 0 0 0 1px #0e7490, 0 0 18px rgb(34 211 238 / 65%)',
    },
    black: {
      background: 'linear-gradient(90deg, #0e7490 0%, #22d3ee 45%, #164e63 100%)',
      boxShadow:
        'inset 0 5px 9px rgb(8 47 73 / 72%), inset 0 0 0 1px #67e8f9, 0 0 16px rgb(34 211 238 / 70%)',
    },
  },
  right: {
    white: {
      background: 'linear-gradient(180deg, #fdba74 0%, #f97316 72%, #c2410c 100%)',
      boxShadow:
        'inset 0 5px 9px rgb(124 45 18 / 48%), inset 0 0 0 1px #c2410c, 0 0 18px rgb(251 146 60 / 65%)',
    },
    black: {
      background: 'linear-gradient(90deg, #9a3412 0%, #fb923c 45%, #7c2d12 100%)',
      boxShadow:
        'inset 0 5px 9px rgb(67 20 7 / 72%), inset 0 0 0 1px #fdba74, 0 0 16px rgb(251 146 60 / 70%)',
    },
  },
} as const;

export function PianoKeyboard({
  range,
  activeNotes,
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
      className="relative h-[clamp(120px,19vh,200px)] w-full overflow-hidden bg-slate-950"
    >
      {keyLayout.map((key) => {
        const hand = activeHandByMidi.get(key.midi);
        const isMiddleC = key.midi === 60;
        const label = getPianoNoteName(key.midi);
        const activeStyle = hand
          ? HAND_STYLES[hand][key.isBlack ? 'black' : 'white']
          : undefined;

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
                : 'bottom-0 z-10 rounded-b-lg border border-slate-300'
            } ${hand ? 'translate-y-1' : ''} ${
              isMiddleC ? 'outline outline-2 outline-offset-[-3px] outline-amber-400' : ''
            }`}
            style={{
              left: key.left,
              width: key.width,
              ...(activeStyle
                ? activeStyle
                : key.isBlack
                  ? {
                      background:
                        'linear-gradient(90deg, #0f172a 0%, #334155 38%, #020617 100%)',
                      boxShadow:
                        'inset 0 3px 5px rgb(255 255 255 / 13%), 0 5px 0 #020617, 0 7px 8px rgb(0 0 0 / 55%)',
                    }
                  : {
                      background:
                        'linear-gradient(180deg, #ffffff 0%, #f1f5f9 72%, #cbd5e1 100%)',
                      boxShadow:
                        'inset 0 0 0 1px rgb(148 163 184 / 45%), 0 5px 0 #64748b, 0 7px 8px rgb(0 0 0 / 30%)',
                    }),
              transform: hand ? 'translateY(4px)' : undefined,
            }}
          >
            {showNoteNames && (
              <span
                className={`pointer-events-none absolute inset-x-0 bottom-2 overflow-hidden text-center font-bold leading-none ${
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
    </div>
  );
}
