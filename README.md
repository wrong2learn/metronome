# Metronome Lab

Metronome Lab is an Angular 21 single-page application for building and playing advanced metronome patterns.

It is designed for musicians who need more than a fixed click track: you can create timeline-based time-signature sequences, assign repeat counts per slot, choose click sound profiles, and save/load presets.

## Tech Stack

- Angular 21 (standalone components + signals)
- Web Audio API with AudioWorklet engine
- Fallback scheduler for browsers without AudioWorklet support
- Local persistence via `localStorage`
- JSON import/export for saved sequence libraries
- Vitest for unit tests

## Project Structure

Top-level folders and files:

- `public/metronome-worklet.js`: audio processor module used by the AudioWorklet engine.
- `src/main.ts`: Angular bootstrap entry point.
- `src/styles.css`: global styles.
- `src/app/`: application source code.

Inside `src/app/`:

- `app.ts`, `app.html`, `app.css`: root shell, mounts page + footer.
- `models/metronome.models.ts`: shared domain types (timeline slots, saved sequences, persisted state, sound profiles, worklet messages).
- `components/`: presentational and container components.
- `services/`: state normalization, audio engine, persistence, IO, wake-lock handling.
- `footer/`: footer component.

## UI Components

- `components/metronome-page/`
	- Main container and orchestration layer.
	- Owns all main state via Angular signals.
	- Connects child components and services.
	- Handles playback lifecycle, keyboard shortcut (Space), and visibility events.

- `components/metronome-header/`
	- App title and top actions.
	- Opens/closes saved sequences menu.
	- Toggles light/dark theme.

- `components/metronome-controls/`
	- BPM stepper and tap-tempo input.
	- Play/Stop button with guarded audio startup.
	- Loop On/Off toggle.
	- Sound profile selector.
	- Editable pre-count (including disabled at 0 beats).
	- Runtime status text (timer + current state).

- `components/timeline-editor/`
	- Timeline slot editor.
	- Per-slot fields: repeat count, numerator, denominator.
	- Slot operations: add, remove, move left/right.
	- Active-slot highlighting while playing.

- `components/saved-sequences-menu/`
	- Save current timeline as a named sequence.
	- Load, edit, and delete existing sequences.
	- Export sequence library to JSON.
	- Import sequence library from JSON.

## Services and Responsibilities

- `services/metronome-audio.service.ts`
	- Initializes and controls the audio engine.
	- Uses AudioWorklet when available.
	- Falls back to a JS scheduler with generated click buffers when needed.
	- Applies live config updates (BPM, timeline, loop, sound profile, pre-count).

- `services/keep-awake.service.ts`
	- Prevents the screen from sleeping during playback.
	- Uses Wake Lock API when available.
	- Falls back to `nosleep.js` if wake lock is unavailable.
	- Reacts to document visibility changes.

- `services/metronome-storage.service.ts`
	- Persists and restores app state from `localStorage`.
	- Uses storage key `metronome.settings.v1`.

- `services/metronome-data.service.ts`
	- Normalizes and validates timeline and sequence data.
	- Sanitizes imported JSON payloads.
	- Clamps BPM and time-signature values to safe ranges.

- `services/sequence-io.service.ts`
	- Exports saved sequences as downloadable JSON.
	- Reads uploaded JSON files via `FileReader`.

## Core Functional Features

- Variable BPM with min/max limits.
- Tap tempo from repeated taps.
- Timeline-based meter programming (multiple slots).
- Repeat count per slot (`xN`) for polymetric/polyrhythmic practice.
- Valid denominator support: `2`, `4`, `8`, `16`.
- Configurable pre-count before timeline playback, including 0 beats to disable it.
- Looping timeline playback.
- Multiple click sound profiles: `classic`, `wood`, `digital`, `soft`, `bell`, `clicky`.
- Real-time playback indicators (beat/bar state + elapsed timer).
- Light/Dark theme toggle.
- Keyboard shortcut: Space to Play/Stop.
- Responsive touch-friendly controls and horizontally scrollable timelines on mobile.
- Saved sequence library with create/update/load/delete.
- Import/export of saved sequences in JSON format.
- Automatic state restore on reload.

## Data Model Overview

Main entities (defined in `models/metronome.models.ts`):

- `TimelineSlot`: one timeline block with numerator, denominator, repeatCount, and UI id.
- `SavedSequence`: named preset with BPM + timeline.
- `PersistedState`: full app state persisted locally.
- `WorkletConfig`: normalized playback configuration sent to audio engine.

## Architecture Diagram

```mermaid
flowchart TD
	A[App Shell<br/>app.ts] --> B[MetronomePageComponent]
	A --> C[FooterComponent]

	B --> D[MetronomeHeaderComponent]
	B --> E[MetronomeControlsComponent]
	B --> F[TimelineEditorComponent]
	B --> G[SavedSequencesMenuComponent]

	B --> H[MetronomeAudioService]
	B --> I[KeepAwakeService]
	B --> J[MetronomeDataService]
	B --> K[MetronomeStorageService]
	B --> L[SequenceIoService]

	H --> M[AudioWorklet<br/>public/metronome-worklet.js]
	H --> N[Fallback Scheduler]

	K --> O[(localStorage)]
	L --> P[JSON Import/Export]
	J --> Q[Data Validation and Normalization]
```

### Runtime Flow

1. User interactions in header, controls, timeline editor, and saved-sequences menu emit events.
2. `MetronomePageComponent` updates signals and computes the next playback/state configuration.
3. `MetronomeAudioService` receives live config updates and drives click playback (worklet first, fallback otherwise).
4. `KeepAwakeService` keeps the screen awake while playback is active.
5. `MetronomeStorageService` persists state so the app can restore session data on reload.
6. `SequenceIoService` and `MetronomeDataService` handle import/export and sanitize external JSON payloads.

## Playback Lifecycle

```mermaid
flowchart TD
	A[User clicks Play or presses Space] --> B[Ensure audio engine]
	B --> C{Pre-count beats > 0?}

	C -- Yes --> D[Run pre-count]
	D --> E[Emit pre-count beat updates]
	E --> F[Start timeline playback]

	C -- No --> F[Start timeline playback]

	F --> G[Play active slot beats]
	G --> H[Advance beat cursor]
	H --> I{End of slot?}

	I -- No --> G
	I -- Yes --> J[Advance slot repeat counter]
	J --> K{Repeat complete?}

	K -- No --> G
	K -- Yes --> L[Move to next slot]
	L --> M{Reached timeline end?}

	M -- No --> G
	M -- Yes --> N{Loop enabled?}

	N -- Yes --> O[Reset slot cursor to first slot]
	O --> G

	N -- No --> P[Stop playback]
	P --> Q[Release keep-awake and reset UI state]
```

This lifecycle is implemented by `MetronomePageComponent` together with `MetronomeAudioService` (worklet or fallback scheduler) and `KeepAwakeService`.

## Local Development

Install dependencies:

```bash
npm install
```

Start dev server:

```bash
npm start
```

Or with Angular CLI directly:

```bash
ng serve
```

Open `http://localhost:4200/`.

## Testing

Run unit tests:

```bash
npm test
```

For a one-off run (non-watch mode):

```bash
npm test -- --watch=false
```

## Build

Create a production build:

```bash
npm run build
```

Build output is generated in `dist/`.
