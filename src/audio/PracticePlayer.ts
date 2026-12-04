import { Sampler, type NoteHandle } from 'smplr';
import type { SongTimeline, TrackRole } from '../domain/song';
import { SyncClock } from './SyncClock';
import { SALAMANDER_PIANO_PRESET } from './salamanderPiano';

export type PracticePhase = 'stopped' | 'count-in' | 'playing' | 'paused';
type HandRole = Extract<TrackRole, 'left' | 'right'>;
type AudibleRole = HandRole | 'backing';

export interface PracticePlayerState {
  phase: PracticePhase;
  countInNumber: number | null;
  isLoading: boolean;
  loadProgress: { loaded: number; total: number } | null;
  error: string | null;
}

export interface PracticeFrame {
  phase: PracticePhase;
  timeMs: number;
  countInNumber: number | null;
}

interface ScheduledVoice {
  handle: NoteHandle;
  role: AudibleRole;
}

const COUNT_IN_SECONDS = 3;
const SCHEDULER_LOOKAHEAD_SECONDS = 0.12;

export class PracticePlayer {
  private readonly song: SongTimeline;
  private readonly clock = new SyncClock();
  private readonly listeners = new Set<(state: PracticePlayerState) => void>();
  private state: PracticePlayerState = {
    phase: 'stopped',
    countInNumber: null,
    isLoading: false,
    loadProgress: null,
    error: null,
  };
  private audioContext: AudioContext | null = null;
  private sampler: ReturnType<typeof Sampler> | null = null;
  private scheduledVoices = new Map<string, ScheduledVoice>();
  private countInOscillators = new Map<OscillatorNode, number>();
  private handMuted: Record<HandRole, boolean> = { left: false, right: false };
  private backingMuted = false;
  private pianoMuted = false;
  private loopEnabled = false;
  private loopStartMs = 0;
  private loopEndMs: number;
  private segmentStartMs = 0;
  private segmentEndMs: number;
  private segmentStartAudioTime = 0;
  private playbackRate = 1;
  private pausedPositionMs = 0;

  constructor(song: SongTimeline) {
    this.song = song;
    this.loopEndMs = song.durationMs;
    this.segmentEndMs = song.durationMs;
  }

  subscribe(listener: (state: PracticePlayerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): PracticePlayerState {
    return this.state;
  }

  getTimeMs(): number {
    if (this.state.phase === 'stopped') {
      return 0;
    }
    return this.state.phase === 'paused'
      ? this.pausedPositionMs
      : this.clock.getTimeMs();
  }

  seek(positionMs: number): void {
    if (!Number.isFinite(positionMs)) {
      throw new RangeError('Seek position must be finite.');
    }
    const position = Math.max(0, Math.min(positionMs, this.song.durationMs));
    this.stopVoices(() => true);
    if (this.state.phase === 'playing') {
      this.beginSegment(position, this.audioContext?.currentTime ?? 0);
    } else if (this.state.phase === 'count-in') {
      this.beginCountIn(position);
    } else {
      this.pausedPositionMs = position;
      this.patchState({ phase: 'paused', countInNumber: null });
    }
  }

  setLoop(startMs: number, endMs: number, enabled: boolean): void {
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs <= startMs ||
      endMs > this.song.durationMs
    ) {
      throw new RangeError('Loop points must be within the song and have A before B.');
    }
    this.loopStartMs = startMs;
    this.loopEndMs = endMs;
    this.loopEnabled = enabled;
    if (this.state.phase === 'playing') {
      this.segmentEndMs = enabled ? endMs : this.song.durationMs;
      if (enabled && this.getTimeMs() >= endMs) {
        this.beginCountIn(startMs);
      }
    } else if (this.state.phase === 'count-in') {
      this.segmentEndMs = enabled ? endMs : this.song.durationMs;
    }
  }

  setHandMuted(hand: HandRole, muted: boolean): void {
    this.handMuted[hand] = muted;
    if (muted) {
      this.stopVoices((voice) => voice.role === hand);
    }
  }

  setBackingMuted(muted: boolean): void {
    this.backingMuted = muted;
    if (muted) {
      this.stopVoices((voice) => voice.role === 'backing');
    }
  }

  setPianoMuted(muted: boolean): void {
    this.pianoMuted = muted;
    if (muted) {
      this.stopVoices(() => true);
    }
  }

  setPlaybackRate(playbackRate: number): void {
    if (!Number.isFinite(playbackRate) || playbackRate < 0.25 || playbackRate > 1) {
      throw new RangeError('Playback rate must be between 0.25 and 1.');
    }
    this.playbackRate = playbackRate;
    if (this.state.phase === 'count-in' && this.audioContext) {
      this.clock.startPractice(
        this.audioContext,
        this.segmentStartMs,
        playbackRate,
        this.segmentStartAudioTime,
      );
    }
    if (this.state.phase === 'playing' && this.audioContext) {
      const currentPositionMs = this.clock.getTimeMs();
      this.stopVoices(() => true);
      if (this.loopEnabled && currentPositionMs >= this.loopEndMs) {
        this.beginCountIn(this.loopStartMs);
        return;
      }
      this.beginSegment(currentPositionMs, this.audioContext.currentTime);
    }
  }

  async play(): Promise<void> {
    let positionMs =
      this.state.phase === 'paused'
        ? this.pausedPositionMs
        : this.loopEnabled
          ? this.loopStartMs
          : 0;
    if (
      this.loopEnabled &&
      (positionMs < this.loopStartMs || positionMs >= this.loopEndMs)
    ) {
      positionMs = this.loopStartMs;
    }
    this.patchState({ isLoading: true, error: null });

    try {
      await this.prepareAudio();
      this.patchState({ isLoading: false });
      this.beginCountIn(positionMs);
    } catch (error) {
      this.patchState({
        isLoading: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  pause(): void {
    if (this.state.phase !== 'playing' && this.state.phase !== 'count-in') {
      return;
    }
    this.pausedPositionMs = this.getTimeMs();
    this.stopCountIn();
    this.stopVoices(() => true);
    this.clock.pause();
    this.patchState({ phase: 'paused', countInNumber: null });
  }

  stop(): void {
    this.stopCountIn();
    this.stopVoices(() => true);
    this.clock.stop();
    this.pausedPositionMs = 0;
    this.patchState({ phase: 'stopped', countInNumber: null });
  }

  advanceFrame(): PracticeFrame {
    const context = this.audioContext;
    if (!context) {
      return {
        phase: this.state.phase,
        timeMs: this.getTimeMs(),
        countInNumber: null,
      };
    }

    const now = context.currentTime;
    if (this.state.phase === 'count-in') {
      const remaining = this.segmentStartAudioTime - now;
      if (remaining <= 0) {
        this.patchState({ phase: 'playing', countInNumber: null });
      } else {
        const countInNumber = Math.min(COUNT_IN_SECONDS, Math.ceil(remaining));
        if (countInNumber !== this.state.countInNumber) {
          this.patchState({ countInNumber });
        }
      }
    }

    if (this.state.phase === 'playing') {
      const segmentEndAudioTime =
        this.segmentStartAudioTime +
        (this.segmentEndMs - this.segmentStartMs) /
          (1000 * this.playbackRate);
      if (now >= segmentEndAudioTime) {
        if (this.loopEnabled) {
          this.beginCountIn(this.loopStartMs);
        } else {
          this.stop();
        }
      } else {
        this.scheduleUpcomingNotes(now, segmentEndAudioTime);
      }
    }

    return {
      phase: this.state.phase,
      timeMs: this.getTimeMs(),
      countInNumber: this.state.countInNumber,
    };
  }

  async dispose(): Promise<void> {
    this.stop();
    const context = this.audioContext;
    this.audioContext = null;
    this.sampler = null;
    if (context && context.state !== 'closed') {
      await context.close();
    }
  }

  private async prepareAudio(): Promise<void> {
    if (!this.audioContext) {
      this.audioContext = new AudioContext();
      this.sampler = Sampler(this.audioContext, {
        preset: SALAMANDER_PIANO_PRESET,
        volume: 82,
        onLoadProgress: (loadProgress) => this.patchState({ loadProgress }),
      });
    }
    await this.audioContext.resume();
    if (!this.sampler) {
      throw new Error('The practice piano sampler could not be initialized.');
    }
    await this.sampler.ready;
  }

  private beginCountIn(positionMs: number): void {
    const context = this.audioContext;
    if (!context) {
      throw new Error('Audio must be ready before starting the count-in.');
    }

    this.stopCountIn();
    this.stopVoices(() => true);
    const startMs =
      this.loopEnabled && positionMs >= this.loopEndMs
        ? this.loopStartMs
        : Math.min(positionMs, this.song.durationMs);
    this.segmentStartMs = startMs;
    this.segmentEndMs = this.loopEnabled ? this.loopEndMs : this.song.durationMs;
    this.segmentStartAudioTime = context.currentTime + COUNT_IN_SECONDS;
    this.pausedPositionMs = startMs;
    this.clock.startPractice(
      context,
      startMs,
      this.playbackRate,
      this.segmentStartAudioTime,
    );

    for (let tick = 0; tick < COUNT_IN_SECONDS; tick += 1) {
      this.scheduleMetronomeClick(context.currentTime + tick);
    }
    this.patchState({
      phase: 'count-in',
      countInNumber: COUNT_IN_SECONDS,
    });
  }

  private beginSegment(positionMs: number, startAudioTime: number): void {
    const context = this.audioContext;
    if (!context) {
      return;
    }
    this.segmentStartMs = positionMs;
    this.segmentEndMs = this.loopEnabled ? this.loopEndMs : this.song.durationMs;
    this.segmentStartAudioTime = startAudioTime;
    this.clock.startPractice(
      context,
      positionMs,
      this.playbackRate,
      startAudioTime,
    );
  }

  private scheduleMetronomeClick(time: number): void {
    const context = this.audioContext;
    if (!context) {
      return;
    }
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.16, time + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.onended = () => this.countInOscillators.delete(oscillator);
    this.countInOscillators.set(oscillator, time + 0.08);
    oscillator.start(time);
    oscillator.stop(time + 0.08);
  }

  private stopCountIn(): void {
    const now = this.audioContext?.currentTime ?? 0;
    for (const [oscillator, endTime] of this.countInOscillators) {
      if (now < endTime) {
        oscillator.stop(now);
      }
    }
    this.countInOscillators.clear();
  }

  private scheduleUpcomingNotes(now: number, segmentEndAudioTime: number): void {
    const sampler = this.sampler;
    if (!sampler || this.pianoMuted) {
      return;
    }
    const scheduleThrough = now + SCHEDULER_LOOKAHEAD_SECONDS;

    for (const track of this.song.tracks) {
      if (
        track.isPercussion ||
        (track.role !== 'left' &&
          track.role !== 'right' &&
          track.role !== 'backing')
      ) {
        continue;
      }
      if (
        (track.role === 'backing' && this.backingMuted) ||
        ((track.role === 'left' || track.role === 'right') &&
          this.handMuted[track.role])
      ) {
        continue;
      }
      for (const note of track.notes) {
        if (
          note.midi < 21 ||
          note.midi > 108 ||
          note.startMs < this.segmentStartMs ||
          note.startMs >= this.segmentEndMs ||
          this.scheduledVoices.has(note.id)
        ) {
          continue;
        }
        const audioTime =
          this.segmentStartAudioTime +
          (note.startMs - this.segmentStartMs) /
            (1000 * this.playbackRate);
        if (audioTime < now - 0.02 || audioTime > scheduleThrough) {
          continue;
        }
        const remainingSegmentMs = this.segmentEndMs - note.startMs;
        const durationSeconds =
          Math.min(note.durationMs, remainingSegmentMs) /
          (1000 * this.playbackRate);
        const handle = sampler.start({
          note: note.midi,
          velocity: Math.round(note.velocity * 127),
          time: audioTime,
          duration: durationSeconds,
          stopId: note.id,
        });
        this.scheduledVoices.set(note.id, { handle, role: track.role });
      }
    }

    if (now >= segmentEndAudioTime) {
      this.stopVoices(() => true);
    }
  }

  private stopVoices(predicate: (voice: ScheduledVoice) => boolean): void {
    for (const [id, voice] of this.scheduledVoices) {
      if (predicate(voice)) {
        voice.handle.stop();
        this.scheduledVoices.delete(id);
      }
    }
  }

  private patchState(patch: Partial<PracticePlayerState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
