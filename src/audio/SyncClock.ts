export type SyncClockMode = 'stopped' | 'practice' | 'spotify';

const MAX_LATENCY_OFFSET_MS = 500;
const SPOTIFY_DRIFT_THRESHOLD_MS = 30;
const SPOTIFY_CORRECTION_RATIO = 0.25;

export class SyncClock {
  private mode: SyncClockMode = 'stopped';
  private playing = false;
  private positionMs = 0;
  private practiceContext: AudioContext | null = null;
  private practiceAnchorSeconds = 0;
  private practiceAnchorPositionMs = 0;
  private practiceRate = 1;
  private spotifyAnchorPositionMs = 0;
  private spotifyAnchorPerformanceMs = 0;
  private latencyOffsetMs = 0;

  startPractice(
    context: AudioContext,
    positionMs = 0,
    playbackRate = 1,
    anchorAudioTimeSeconds = context.currentTime,
  ): void {
    this.assertFiniteNonNegative(positionMs, 'positionMs');
    this.assertPositive(playbackRate, 'playbackRate');
    this.assertFiniteNonNegative(anchorAudioTimeSeconds, 'anchorAudioTimeSeconds');
    this.mode = 'practice';
    this.playing = true;
    this.practiceContext = context;
    this.practiceAnchorSeconds = anchorAudioTimeSeconds;
    this.practiceAnchorPositionMs = positionMs;
    this.practiceRate = playbackRate;
    this.positionMs = positionMs;
  }

  startSpotify(positionMs: number, performanceTimeMs = performance.now()): void {
    this.assertFiniteNonNegative(positionMs, 'positionMs');
    this.assertFiniteNonNegative(performanceTimeMs, 'performanceTimeMs');
    this.mode = 'spotify';
    this.playing = true;
    this.spotifyAnchorPositionMs = positionMs;
    this.spotifyAnchorPerformanceMs = performanceTimeMs;
    this.positionMs = positionMs;
  }

  updateSpotify(positionMs: number, performanceTimeMs = performance.now()): void {
    this.assertFiniteNonNegative(positionMs, 'positionMs');
    this.assertFiniteNonNegative(performanceTimeMs, 'performanceTimeMs');
    if (this.mode !== 'spotify') {
      return;
    }

    const predictedPositionMs = this.getSpotifyPosition(performanceTimeMs);
    const driftMs = positionMs - predictedPositionMs;
    if (Math.abs(driftMs) > SPOTIFY_DRIFT_THRESHOLD_MS) {
      this.spotifyAnchorPositionMs =
        predictedPositionMs + driftMs * SPOTIFY_CORRECTION_RATIO;
      this.spotifyAnchorPerformanceMs = performanceTimeMs;
    }
  }

  setPracticeRate(playbackRate: number): void {
    this.assertPositive(playbackRate, 'playbackRate');
    if (this.mode !== 'practice' || !this.practiceContext) {
      throw new Error('Practice playback rate can only be changed in practice mode.');
    }

    const currentPositionMs = this.playing
      ? this.getPracticePosition()
      : this.positionMs;
    this.practiceAnchorPositionMs = currentPositionMs;
    this.practiceAnchorSeconds = this.practiceContext.currentTime;
    this.practiceRate = playbackRate;
    this.positionMs = currentPositionMs;
  }

  setLatencyOffsetMs(offsetMs: number): void {
    if (!Number.isFinite(offsetMs)) {
      throw new RangeError('offsetMs must be a finite number.');
    }
    this.latencyOffsetMs = Math.max(
      -MAX_LATENCY_OFFSET_MS,
      Math.min(MAX_LATENCY_OFFSET_MS, offsetMs),
    );
  }

  getTimeMs(performanceTimeMs = performance.now()): number {
    const positionMs =
      this.mode === 'practice' && this.playing
        ? this.getPracticePosition()
        : this.mode === 'spotify' && this.playing
          ? this.getSpotifyPosition(performanceTimeMs)
          : this.positionMs;
    return Math.max(0, positionMs + this.latencyOffsetMs);
  }

  getMode(): SyncClockMode {
    return this.mode;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  pause(performanceTimeMs = performance.now()): void {
    if (!this.playing) {
      return;
    }

    this.positionMs =
      this.mode === 'practice'
        ? this.getPracticePosition()
        : this.mode === 'spotify'
          ? this.getSpotifyPosition(performanceTimeMs)
          : this.positionMs;
    this.playing = false;
  }

  stop(): void {
    this.mode = 'stopped';
    this.playing = false;
    this.positionMs = 0;
    this.practiceContext = null;
  }

  private getPracticePosition(): number {
    if (!this.practiceContext) {
      return this.positionMs;
    }
    const elapsedSeconds =
      this.practiceContext.currentTime - this.practiceAnchorSeconds;
    return (
      this.practiceAnchorPositionMs +
      Math.max(0, elapsedSeconds) * 1000 * this.practiceRate
    );
  }

  private getSpotifyPosition(performanceTimeMs: number): number {
    const elapsedMs = Math.max(
      0,
      performanceTimeMs - this.spotifyAnchorPerformanceMs,
    );
    return this.spotifyAnchorPositionMs + elapsedMs;
  }

  private assertFiniteNonNegative(value: number, name: string): void {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`${name} must be a finite, non-negative number.`);
    }
  }

  private assertPositive(value: number, name: string): void {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`${name} must be a finite, positive number.`);
    }
  }
}
