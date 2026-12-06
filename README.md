# Piano Tutor

A visual piano-learning reference designed for a laptop or tablet on an acoustic piano music stand.

## Current implementation: Steps 1–4

The app includes the domain models, a dual-mode playback clock, a generated C–G–Am–F demo timeline, an 88-key keyboard with Auto-Fit range, and a Canvas note highway with measure guides, chord banner, and pressed-hand colors. Practice mode uses the Salamander Grand Piano sampler with tempo scaling, A/B looping, hand/backing/piano mutes, and an audible three-second count-in. The practice catalog includes two Mutopia Project public-domain MIDI pieces; other MIDI files can be dropped into the app and assigned to either hand, backing audio, or muted. The optional Spotify mode uses PKCE and Spotify's Web Playback SDK.

Playback enters Focus View automatically. Focus View hides the menus and expands the note highway and keyboard to the screen, while keeping playback and “Show menus” controls visible; press Escape to restore the menus.

### Folder structure

```text
src/
  audio/
    PracticePlayer.ts  # Count-in, loop, hand mute, tempo, and sampler scheduling
    SpotifyReferencePlayer.ts # Spotify PKCE auth, search, playback, and clock
    SyncClock.ts       # AudioContext-anchored practice and interpolated Spotify clock
    salamanderPiano.ts # Salamander Grand Piano sample preset for smplr
  data/
    demoSong.ts        # Generated four-bar C–G–Am–F song
    importMidi.ts      # MIDI parsing, hand-role defaults, and chord detection
    songCatalog.ts     # Bundled MIDI catalog metadata and source links
  components/
    PianoKeyboard.tsx  # Responsive 88-key keyboard and pressed-key visuals
    PianoRollCanvas.tsx # DPR-scaled RAF highway, beats, chord banner, and notes
  domain/
    song.ts            # SongTimeline, Track, NoteEvent, and chord types
  piano/
    keyboardGeometry.ts # MIDI range, key bounds, and pixel coordinate mapping
  App.tsx              # MIDI mixer, dual playback modes, and kid-friendly controls
  index.css            # Tailwind entry point and global styles
  main.tsx             # React entry point
index.html
public/songs/         # Public-domain Mutopia Project MIDI files
vite.config.ts
tsconfig.json
tsconfig.app.json
tsconfig.node.json
```

### Packages

Installed for this scaffold:

```sh
npm install react react-dom
npm install -D typescript @types/node @types/react @types/react-dom vite @vitejs/plugin-react tailwindcss @tailwindcss/vite
```

Installed for practice audio and MIDI parsing:

```sh
npm install smplr @tonejs/midi
```

### Spotify setup (optional)

Create a Spotify Developer application, enable Web Playback, and add the exact local redirect URL to its allowed Redirect URIs (for example `http://localhost:5173/`). Spotify Web Playback requires a Premium account. Set these values in an untracked `.env.local` file in the project root:

```dotenv
VITE_SPOTIFY_CLIENT_ID=your_spotify_client_id
VITE_SPOTIFY_REDIRECT_URI=http://localhost:5173/
```

Restart Vite after editing the environment file. The browser uses Authorization Code with PKCE; no client secret is required or should be added. Refresh tokens are kept in session storage, and Spotify playback audio is not analyzed with Web Audio.

Spotify's Web Playback SDK is loaded from Spotify's hosted SDK script at integration time; PKCE uses browser APIs and does not need a separate OAuth package.

The practice sampler loads Salamander Grand Piano MP3 samples from the public Tone.js sample host on demand. Imported percussion tracks are listed but ignored by the piano roll and practice sampler. Single piano/keyboard tracks are split at MIDI 60; other track assignments can be changed in the mixer. Spotify reference playback is full speed, with a ±500 ms visual offset and adjustable fall speed.

### Bundled practice catalog

The included MIDI assets are identified as Public Domain on their Mutopia Project records:

| Piece | Source record | License |
| --- | --- | --- |
| J. S. Bach, *Polonaise in F major, BWV Anh. 117a* | [Mutopia piece 1013](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1013) | Public Domain |
| Beethoven, *Piano Sonata No. 1, Op. 2 No. 1, I. Allegro* | [Mutopia piece 1211](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1211) | Public Domain |

The source MIDI files are bundled in `public/songs/`; choose them from the Catalog control. Check the linked source records for license details before reusing or redistributing the assets.

### Commands

```sh
npm run dev       # Start the Vite development server
npm run build     # Type-check and create a production build
npm run preview   # Preview the production build locally
```

### Publish on GitHub Pages

The repository includes a GitHub Actions workflow that builds and deploys the
app when changes are pushed to `main`.

1. Push this repository to GitHub. If it should be publicly available, change
   its visibility to **Public** in **Settings → General → Danger Zone**.
2. In **Settings → Pages**, set the build and deployment source to **GitHub
   Actions**.
3. After the workflow succeeds, the app will be available at
   `https://johanplar.github.io/pianotutor/`.

The Spotify client ID is public browser configuration, not a client secret. To
enable Spotify on the deployed site, add a repository Actions variable named
`VITE_SPOTIFY_CLIENT_ID` in **Settings → Secrets and variables → Actions →
Variables**. Then add
`https://johanplar.github.io/pianotutor/` to the Spotify app's allowed Redirect
URIs. The workflow supplies this redirect URI during the production build.
Spotify remains optional; the practice demo and bundled catalog do not require
credentials. Never put a Spotify client secret in this frontend app.
