import { useEffect, useRef } from 'react';
import {
  isHandTrack,
  type HandTrack,
  type SongTimeline,
} from '../domain/song';
import type { PracticeFrame } from '../audio/PracticePlayer';
import {
  getPianoKeyLayout,
  getPianoNoteName,
  type MidiRange,
} from '../piano/keyboardGeometry';
import type { ActivePianoNote } from './PianoKeyboard';

interface PianoRollCanvasProps {
  song: SongTimeline;
  range: MidiRange;
  player: PlaybackFrameSource;
  pixelsPerSecond: number;
  focusMode: boolean;
  showNoteNames: boolean;
  onActiveNotesChange: (notes: ActivePianoNote[]) => void;
  onCanvasError: (message: string) => void;
}

const CHORD_BANNER_HEIGHT = 42;
const HAND_COLORS = {
  left: { fill: '#06b6d4', glow: '#22d3ee' },
  right: { fill: '#f97316', glow: '#fb923c' },
} as const;

export interface PlaybackFrameSource {
  advanceFrame(): PracticeFrame;
}

export function PianoRollCanvas(props: PianoRollCanvasProps) {
  const { focusMode } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latestProps = useRef(props);
  const activeNotesSignature = useRef('');
  latestProps.current = props;

  useEffect(() => {
    let animationFrame = 0;
    let hasReportedCanvasError = false;
    let previousWidth = 0;
    let previousHeight = 0;
    let previousPixelRatio = 0;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }

      const {
        song,
        range,
        player,
        pixelsPerSecond,
        showNoteNames,
        onActiveNotesChange,
        onCanvasError,
      } = latestProps.current;
      const rect = canvas.getBoundingClientRect();
      const pixelRatio = window.devicePixelRatio || 1;
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      if (
        width !== previousWidth ||
        height !== previousHeight ||
        pixelRatio !== previousPixelRatio
      ) {
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(height * pixelRatio);
        previousWidth = width;
        previousHeight = height;
        previousPixelRatio = pixelRatio;
      }

      const context = canvas.getContext('2d');
      const frame = player.advanceFrame();
      const handTracks = song.tracks.filter(isHandTrack);
      if (context) {
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        drawPianoRoll(
          context,
          width,
          height,
          song,
          handTracks,
          range,
          frame,
          showNoteNames,
          pixelsPerSecond,
        );
      } else if (!hasReportedCanvasError) {
        hasReportedCanvasError = true;
        onCanvasError('This browser does not support 2D canvas rendering.');
      }

      const activeNotes = getActiveNotes(handTracks, frame);
      const signature = activeNotes
        .map(({ midi, hand }) => `${midi}:${hand}`)
        .join(',');
      if (signature !== activeNotesSignature.current) {
        activeNotesSignature.current = signature;
        onActiveNotesChange(activeNotes);
      }

      animationFrame = requestAnimationFrame(renderFrame);
    };

    animationFrame = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(animationFrame);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Falling note piano roll with a chord banner and beat guides"
      className={`block w-full bg-slate-900 ${
        focusMode ? 'min-h-0 flex-1' : 'h-[clamp(150px,22vh,320px)]'
      }`}
    />
  );
}

function getActiveNotes(
  tracks: readonly HandTrack[],
  frame: PracticeFrame,
): ActivePianoNote[] {
  if (frame.phase !== 'playing') {
    return [];
  }
  const activeByMidi = new Map<number, ActivePianoNote>();
  for (const track of tracks) {
    for (const note of track.notes) {
      if (
        note.startMs <= frame.timeMs &&
        note.startMs + note.durationMs > frame.timeMs
      ) {
        activeByMidi.set(note.midi, { midi: note.midi, hand: track.role });
      }
    }
  }
  return [...activeByMidi.values()];
}

function drawPianoRoll(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  song: SongTimeline,
  handTracks: readonly HandTrack[],
  range: MidiRange,
  frame: PracticeFrame,
  showNoteNames: boolean,
  pixelsPerSecond: number,
): void {
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#07111f';
  context.fillRect(0, 0, width, height);

  const strikeY = height - 3;
  const visibleDurationMs =
    ((strikeY - CHORD_BANNER_HEIGHT) / pixelsPerSecond) * 1000;
  const keys = getPianoKeyLayout(range, width);
  const keyBoundsByMidi = new Map(
    keys.map(({ midi, left, width: keyWidth }) => [
      midi,
      { left, width: keyWidth },
    ]),
  );

  drawBeatLines(
    context,
    width,
    strikeY,
    song,
    frame.timeMs,
    visibleDurationMs,
    pixelsPerSecond,
  );
  drawOctaveGuides(context, keys, CHORD_BANNER_HEIGHT, strikeY);
  drawNotes(
    context,
    width,
    CHORD_BANNER_HEIGHT,
    strikeY,
    handTracks,
    keyBoundsByMidi,
    frame.timeMs,
    showNoteNames,
    pixelsPerSecond,
  );
  drawChordBanner(context, width, song, frame.timeMs);
  drawStrikeLine(context, width, strikeY);
  drawPlaybackOverlay(context, width, height, frame);
}

function drawBeatLines(
  context: CanvasRenderingContext2D,
  width: number,
  strikeY: number,
  song: SongTimeline,
  timeMs: number,
  visibleDurationMs: number,
  pixelsPerSecond: number,
): void {
  const beatMs = 60_000 / song.tempoBpm;
  const firstBeat = Math.max(0, Math.floor(timeMs / beatMs));
  const lastBeat = Math.ceil((timeMs + visibleDurationMs) / beatMs);
  const measureMs = beatMs * song.beatsPerBar;

  for (let beat = firstBeat; beat <= lastBeat; beat += 1) {
    const beatTimeMs = beat * beatMs;
    const y = strikeY - ((beatTimeMs - timeMs) * pixelsPerSecond) / 1000;
    if (y < CHORD_BANNER_HEIGHT || y > strikeY) {
      continue;
    }
    const isMeasure = beat % song.beatsPerBar === 0;
    context.beginPath();
    context.strokeStyle = isMeasure
      ? 'rgb(226 232 240 / 27%)'
      : 'rgb(148 163 184 / 11%)';
    context.lineWidth = isMeasure ? 1.25 : 1;
    context.moveTo(0, Math.round(y) + 0.5);
    context.lineTo(width, Math.round(y) + 0.5);
    context.stroke();
    if (isMeasure) {
      context.fillStyle = 'rgb(203 213 225 / 55%)';
      context.font = '11px ui-sans-serif, system-ui, sans-serif';
      context.fillText(`BAR ${Math.floor(beatTimeMs / measureMs) + 1}`, 8, y - 4);
    }
  }
}

function drawOctaveGuides(
  context: CanvasRenderingContext2D,
  keys: ReturnType<typeof getPianoKeyLayout>,
  top: number,
  bottom: number,
): void {
  for (const key of keys) {
    if (key.midi % 12 !== 0) {
      continue;
    }
    context.beginPath();
    context.strokeStyle =
      key.midi === 60 ? 'rgb(251 191 36 / 40%)' : 'rgb(148 163 184 / 13%)';
    context.lineWidth = key.midi === 60 ? 1.5 : 1;
    context.moveTo(Math.round(key.center) + 0.5, top);
    context.lineTo(Math.round(key.center) + 0.5, bottom);
    context.stroke();
  }
}

function drawNotes(
  context: CanvasRenderingContext2D,
  width: number,
  top: number,
  strikeY: number,
  handTracks: readonly HandTrack[],
  keyBoundsByMidi: ReadonlyMap<number, { left: number; width: number }>,
  timeMs: number,
  showNoteNames: boolean,
  pixelsPerSecond: number,
): void {
  for (const track of handTracks) {
    const colors = HAND_COLORS[track.role];
    for (const note of track.notes) {
      const bounds = keyBoundsByMidi.get(note.midi);
      if (!bounds) {
        continue;
      }
      const hitY =
        strikeY - ((note.startMs - timeMs) * pixelsPerSecond) / 1000;
      const noteHeight = Math.max(
        8,
        (note.durationMs * pixelsPerSecond) / 1000,
      );
      const noteTop = hitY - noteHeight;
      if (hitY < top || noteTop > strikeY) {
        continue;
      }
      const left = Math.max(0, bounds.left + 1);
      const noteWidth = Math.max(
        2,
        Math.min(width - left, bounds.width - 2),
      );
      const visibleTop = Math.max(top, noteTop);
      const visibleBottom = Math.min(strikeY, hitY);
      const visibleHeight = Math.max(1, visibleBottom - visibleTop);

      context.save();
      context.globalAlpha = 0.86;
      context.shadowColor = colors.glow;
      context.shadowBlur = 9;
      context.fillStyle = colors.fill;
      context.fillRect(left, visibleTop, noteWidth, visibleHeight);
      context.shadowBlur = 0;
      context.strokeStyle = colors.glow;
      context.lineWidth = 1;
      context.strokeRect(left + 0.5, visibleTop + 0.5, noteWidth - 1, visibleHeight - 1);

      if (showNoteNames && visibleHeight >= 17 && noteWidth >= 22) {
        context.fillStyle = '#fff';
        context.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(
          getPianoNoteName(note.midi),
          left + noteWidth / 2,
          visibleTop + Math.min(visibleHeight / 2, 14),
          noteWidth - 4,
        );
      }
      context.restore();
    }
  }
}

function drawChordBanner(
  context: CanvasRenderingContext2D,
  width: number,
  song: SongTimeline,
  timeMs: number,
): void {
  context.fillStyle = '#0c1a2a';
  context.fillRect(0, 0, width, CHORD_BANNER_HEIGHT);
  context.strokeStyle = 'rgb(148 163 184 / 24%)';
  context.beginPath();
  context.moveTo(0, CHORD_BANNER_HEIGHT - 0.5);
  context.lineTo(width, CHORD_BANNER_HEIGHT - 0.5);
  context.stroke();

  const chord = song.chords.find(
    ({ startMs, durationMs }) =>
      startMs <= timeMs && startMs + durationMs > timeMs,
  );
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
  context.fillStyle = '#94a3b8';
  context.fillText('CURRENT CHORD', 14, CHORD_BANNER_HEIGHT / 2);
  context.font = 'bold 21px ui-sans-serif, system-ui, sans-serif';
  context.fillStyle = chord ? '#fbbf24' : '#64748b';
  context.fillText(chord?.name ?? '—', 124, CHORD_BANNER_HEIGHT / 2);
}

function drawStrikeLine(
  context: CanvasRenderingContext2D,
  width: number,
  strikeY: number,
): void {
  context.save();
  context.shadowColor = '#f8fafc';
  context.shadowBlur = 9;
  context.strokeStyle = '#f8fafc';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(0, strikeY);
  context.lineTo(width, strikeY);
  context.stroke();
  context.restore();
}

function drawPlaybackOverlay(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  frame: PracticeFrame,
): void {
  if (frame.phase !== 'count-in' && frame.phase !== 'paused') {
    return;
  }
  context.fillStyle = 'rgb(2 6 23 / 40%)';
  context.fillRect(0, CHORD_BANNER_HEIGHT, width, height - CHORD_BANNER_HEIGHT);
  context.fillStyle = frame.phase === 'count-in' ? '#fbbf24' : '#e2e8f0';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '900 64px ui-sans-serif, system-ui, sans-serif';
  context.fillText(
    frame.phase === 'count-in'
      ? String(frame.countInNumber ?? COUNT_IN_SECONDS)
      : 'PAUSED',
    width / 2,
    CHORD_BANNER_HEIGHT + (height - CHORD_BANNER_HEIGHT) / 2,
  );
}

const COUNT_IN_SECONDS = 3;
