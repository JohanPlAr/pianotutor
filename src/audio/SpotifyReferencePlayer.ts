import { SyncClock } from './SyncClock';
import type { PracticeFrame } from './PracticePlayer';

const SPOTIFY_SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
const REFRESH_TOKEN_KEY = 'piano-tutor.spotify.refresh-token';
const OAUTH_STATE_KEY = 'piano-tutor.spotify.oauth-state';
const CODE_VERIFIER_KEY = 'piano-tutor.spotify.code-verifier';
const SCOPES = [
  'streaming',
  'user-read-email',
  'user-library-read',
  'user-read-private',
  'user-modify-playback-state',
  'user-read-playback-state',
].join(' ');

export interface SpotifyTrackResult {
  id: string;
  name: string;
  uri: string;
  artists: string[];
  albumImage: string | null;
}

export interface SpotifyReferenceState {
  isConnected: boolean;
  isReady: boolean;
  isPlaying: boolean;
  currentTrack: string | null;
  error: string | null;
}

interface SpotifyPlaybackState {
  position: number;
  duration: number;
  paused: boolean;
  track_window: {
    current_track: {
      name: string;
      artists: Array<{ name: string }>;
    } | null;
  };
}

interface SpotifySdkPlayer {
  addListener(
    event: string,
    callback: (data: SpotifyPlaybackState | { device_id: string } | { message: string }) => void,
  ): boolean;
  connect(): Promise<boolean>;
  disconnect(): void;
  getCurrentState(): Promise<SpotifyPlaybackState | null>;
  activateElement(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(positionMs: number): Promise<void>;
}

interface SpotifySdkConstructorOptions {
  name: string;
  getOAuthToken: (callback: (token: string) => void) => void;
  volume: number;
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: SpotifySdkConstructorOptions) => SpotifySdkPlayer;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
    __pianoTutorSpotifySdkPromise?: Promise<void>;
  }
}

export class SpotifyReferencePlayer {
  private readonly clientId = import.meta.env.VITE_SPOTIFY_CLIENT_ID?.trim() ?? '';
  private readonly redirectUri =
    import.meta.env.VITE_SPOTIFY_REDIRECT_URI?.trim() ?? '';
  private readonly clock = new SyncClock();
  private readonly listeners = new Set<
    (state: SpotifyReferenceState) => void
  >();
  private state: SpotifyReferenceState = {
    isConnected: false,
    isReady: false,
    isPlaying: false,
    currentTrack: null,
    error: null,
  };
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;
  private player: SpotifySdkPlayer | null = null;
  private deviceId: string | null = null;

  subscribe(listener: (state: SpotifyReferenceState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): SpotifyReferenceState {
    return this.state;
  }

  async connect(): Promise<void> {
    this.assertConfiguration();
    const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
    if (!this.accessToken && !refreshToken) {
      await this.authorize();
      return;
    }

    await this.getAccessToken();
    await loadSpotifySdk();
    if (!window.Spotify) {
      throw new Error('Spotify Web Playback SDK did not initialize.');
    }

    if (this.player && this.state.isReady) {
      return;
    }
    if (!this.player) {
      this.player = new window.Spotify.Player({
        name: 'Piano Tutor Reference Player',
        volume: 0.65,
        getOAuthToken: (callback) => {
          void this.getAccessToken()
            .then(callback)
            .catch((error: unknown) =>
              this.patchState({
                error: `Spotify authorization expired: ${errorMessage(error)}`,
              }),
            );
        },
      });
      this.player.addListener('ready', (data) => {
        if ('device_id' in data) {
          this.deviceId = data.device_id;
          this.patchState({ isReady: true, isConnected: true, error: null });
        }
      });
      this.player.addListener('not_ready', () => {
        this.deviceId = null;
        this.patchState({ isReady: false, isConnected: false });
      });
      this.player.addListener('player_state_changed', (data) => {
        if (!('position' in data)) {
          return;
        }
        this.receivePlaybackState(data);
      });
      this.player.addListener('initialization_error', (data) => {
        this.patchSdkError('Spotify initialization failed', data);
      });
      this.player.addListener('authentication_error', (data) => {
        this.patchSdkError('Spotify authentication failed', data);
      });
      this.player.addListener('account_error', (data) => {
        this.patchSdkError(
          'Spotify Premium is required for Web Playback',
          data,
        );
      });
      this.player.addListener('playback_error', (data) => {
        this.patchSdkError('Spotify playback failed', data);
      });
    }

    const connected = await this.player.connect();
    if (!connected) {
      this.player = null;
      throw new Error('Could not connect to Spotify Web Playback.');
    }
    this.patchState({ isConnected: true, error: null });
    await this.syncCurrentState();
  }

  async completeAuthRedirect(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const oauthError = params.get('error');
    if (!code && !oauthError) {
      return;
    }
    this.assertConfiguration();
    const returnedState = params.get('state');
    const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
    const verifier = sessionStorage.getItem(CODE_VERIFIER_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(CODE_VERIFIER_KEY);
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.hash}`,
    );

    if (oauthError) {
      throw new Error(`Spotify authorization was denied: ${oauthError}`);
    }
    if (!returnedState || returnedState !== expectedState || !verifier || !code) {
      throw new Error('Spotify sign-in could not be verified. Please reconnect.');
    }

    const tokenData = await requestToken({
      client_id: this.clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri,
      code_verifier: verifier,
    });
    this.storeTokenResponse(tokenData);
    await this.connect();
  }

  async searchTracks(query: string): Promise<SpotifyTrackResult[]> {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      return [];
    }
    const token = await this.getAccessToken();
    const response = await fetch(
      `https://api.spotify.com/v1/search?type=track&limit=8&q=${encodeURIComponent(normalizedQuery)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) {
      throw new Error(`Spotify search failed (${response.status}).`);
    }
    const data = (await response.json()) as {
      tracks?: { items?: SpotifyApiTrack[] };
    };
    return (data.tracks?.items ?? []).map((track) => ({
      id: track.id,
      name: track.name,
      uri: track.uri,
      artists: track.artists.map((artist) => artist.name),
      albumImage: track.album.images[0]?.url ?? null,
    }));
  }

  async getSavedTracks(): Promise<SpotifyTrackResult[]> {
    const token = await this.getAccessToken();
    const response = await fetch(
      'https://api.spotify.com/v1/me/tracks?limit=8',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) {
      throw new Error(`Could not load saved Spotify tracks (${response.status}).`);
    }
    const data = (await response.json()) as {
      items?: Array<{ track: SpotifyApiTrack }>;
    };
    return (data.items ?? []).map(({ track }) => ({
      id: track.id,
      name: track.name,
      uri: track.uri,
      artists: track.artists.map((artist) => artist.name),
      albumImage: track.album.images[0]?.url ?? null,
    }));
  }

  async playTrack(uri: string): Promise<void> {
    const player = this.requireReadyPlayer();
    await player.activateElement();
    const token = await this.getAccessToken();
    const device = this.deviceId;
    if (!device) {
      throw new Error('Spotify playback device is not ready yet.');
    }
    const response = await fetch(
      `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(device)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uris: [uri] }),
      },
    );
    if (!response.ok) {
      throw new Error(`Spotify could not start this track (${response.status}).`);
    }
    this.patchState({ error: null });
  }

  async togglePlayback(): Promise<void> {
    const player = this.requireReadyPlayer();
    if (this.state.isPlaying) {
      await player.pause();
    } else {
      await player.resume();
    }
  }

  async seek(positionMs: number): Promise<void> {
    if (!Number.isFinite(positionMs) || positionMs < 0) {
      throw new RangeError('Spotify seek position must be finite and non-negative.');
    }
    await this.requireReadyPlayer().seek(positionMs);
    if (this.state.isPlaying) {
      this.clock.startSpotify(positionMs);
    } else {
      this.clock.startSpotify(positionMs);
      this.clock.pause();
    }
  }

  async syncCurrentState(): Promise<void> {
    const playbackState = await this.player?.getCurrentState();
    if (playbackState) {
      this.receivePlaybackState(playbackState);
    }
  }

  setLatencyOffsetMs(offsetMs: number): void {
    this.clock.setLatencyOffsetMs(offsetMs);
  }

  advanceFrame(): PracticeFrame {
    return {
      phase: this.state.isPlaying
        ? 'playing'
        : this.state.currentTrack
          ? 'paused'
          : 'stopped',
      timeMs: this.clock.getTimeMs(),
      countInNumber: null,
    };
  }

  disconnect(): void {
    this.player?.disconnect();
    this.player = null;
    this.deviceId = null;
    this.clock.stop();
    this.patchState({
      isConnected: false,
      isReady: false,
      isPlaying: false,
      currentTrack: null,
    });
  }

  private receivePlaybackState(playbackState: SpotifyPlaybackState): void {
    const currentTrack = playbackState.track_window.current_track;
    if (playbackState.paused) {
      this.clock.startSpotify(playbackState.position);
      this.clock.pause();
    } else if (this.clock.getMode() === 'spotify' && this.clock.isPlaying()) {
      this.clock.updateSpotify(playbackState.position);
    } else {
      this.clock.startSpotify(playbackState.position);
    }
    this.patchState({
      isPlaying: !playbackState.paused,
      currentTrack: currentTrack
        ? `${currentTrack.name} · ${currentTrack.artists.map(({ name }) => name).join(', ')}`
        : null,
    });
  }

  private async authorize(): Promise<void> {
    const state = randomBase64Url(24);
    const verifier = randomBase64Url(64);
    const challenge = await sha256Base64Url(verifier);
    sessionStorage.setItem(OAUTH_STATE_KEY, state);
    sessionStorage.setItem(CODE_VERIFIER_KEY, verifier);
    const params = new URLSearchParams({
      client_id: this.clientId,
      response_type: 'code',
      redirect_uri: this.redirectUri,
      scope: SCOPES,
      state,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });
    window.location.assign(`https://accounts.spotify.com/authorize?${params}`);
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.accessToken;
    }
    const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
    if (!refreshToken) {
      throw new Error('Connect your Spotify account to continue.');
    }
    const tokenData = await requestToken({
      client_id: this.clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    this.storeTokenResponse(tokenData);
    if (!this.accessToken) {
      throw new Error('Spotify did not return an access token.');
    }
    return this.accessToken;
  }

  private storeTokenResponse(tokenData: TokenResponse): void {
    this.accessToken = tokenData.access_token;
    this.tokenExpiresAt = Date.now() + tokenData.expires_in * 1000;
    if (tokenData.refresh_token) {
      sessionStorage.setItem(REFRESH_TOKEN_KEY, tokenData.refresh_token);
    }
  }

  private requireReadyPlayer(): SpotifySdkPlayer {
    if (!this.player || !this.deviceId || !this.state.isReady) {
      throw new Error('Connect Spotify and wait for its playback device to be ready.');
    }
    return this.player;
  }

  private assertConfiguration(): void {
    if (!this.clientId || !this.redirectUri) {
      throw new Error(
        'Set VITE_SPOTIFY_CLIENT_ID and VITE_SPOTIFY_REDIRECT_URI in your local environment to use Spotify.',
      );
    }
  }

  private patchSdkError(
    prefix: string,
    data: { message: string } | { device_id: string } | SpotifyPlaybackState,
  ): void {
    if ('message' in data) {
      this.patchState({ error: `${prefix}: ${data.message}` });
    }
  }

  private patchState(patch: Partial<SpotifyReferenceState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
}

interface SpotifyApiTrack {
  id: string;
  name: string;
  uri: string;
  artists: Array<{ name: string }>;
  album: { images: Array<{ url: string }> };
}

async function requestToken(
  parameters: Record<string, string>,
): Promise<TokenResponse> {
  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(parameters),
  });
  if (!response.ok) {
    throw new Error(`Spotify token request failed (${response.status}).`);
  }
  return (await response.json()) as TokenResponse;
}

function loadSpotifySdk(): Promise<void> {
  if (window.Spotify) {
    return Promise.resolve();
  }
  if (window.__pianoTutorSpotifySdkPromise) {
    return window.__pianoTutorSpotifySdkPromise;
  }
  window.__pianoTutorSpotifySdkPromise = new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const script = document.createElement('script');
    script.src = SPOTIFY_SDK_URL;
    script.async = true;
    script.onerror = () => reject(new Error('Could not load Spotify Web Playback SDK.'));
    document.head.append(script);
  });
  return window.__pianoTutorSpotifySdkPromise;
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return bytesToBase64Url(new Uint8Array(digest));
}

function randomBase64Url(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToBase64Url(bytes);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/g, '');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
