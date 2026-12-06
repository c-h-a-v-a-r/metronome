# Guitar Practice Metronome & Timing Evaluator (PWA) — Project Plan

## 1. Project Overview
A Progressive Web App (PWA) built for Android browsers (Chrome) that combines a sample-accurate metronome with real-time microphone timing evaluation. Designed specifically for guitar practice in **speaker mode** (with an optional **headphone mode** bypass), it isolates guitar transients from metronome ticks and room noise to score timing accuracy during both **audible click bars** and **silent drop-out bars**.

---

## 2. Core Features & Requirements

### Metronome Engine
* **Sample-Accurate Timing:** Hardware-clock audio scheduling (`AudioContext.currentTime`) decoupled from browser UI/OS thread jitter.
* **Tempo Controls:** Smooth BPM slider, `-`/`+` fine-tuning buttons, direct numeric input (30–280 BPM), and **Tap Tempo** (rolling average of last 4–8 taps).
* **Time Signatures & Custom Accents:** Support for standard and odd meters (`4/4`, `3/4`, `6/8`, `5/4`, `7/8`, `9/8`, `12/8`, plus custom meters) with interactive per-beat accent states (**High Accent**, **Normal**, **Subdivision**, **Mute**).
* **Count-In:** Configurable 0-, 1-, or 2-bar lead-in before evaluation begins.
* **Silent-Bar Drop-Out:** Programmable play/mute bar cycles (e.g., 2 bars ON / 2 bars OFF) to test internal rhythm stability.
* **Sound Choices:** Synthesized tones (Digital Ping, Triangle/Bell, Woodblock, Rimshot) engineered with distinct frequency profiles and ultra-short decay (12–20 ms).

### Acoustic Isolation & Timing Evaluation (Speaker Mode)
* **3-Stage Automatic Latency & Bleed Calibration:** ~5-second calibration routine that (1) measures ambient noise floor, (2) emits mid-band test pulses (notch bypassed) to measure exact Android hardware round-trip delay (ms), and (3) profiles residual click bleed of the active metronome sound through the active filter graph.
* **Multi-Stage DSP Isolation (No Hard Beat Muting):**
  * **Bandpass / Dynamic Notch Filtering:** High-pass filter (~80 Hz) removes room rumble; cascaded low-pass (~1.5 kHz, 24 dB/oct) attenuates high-frequency clicks (Ping/Bell), and a dynamic notch filter attenuates mid-band clicks (Woodblock/Rimshot) while preserving guitar fundamentals.
  * **Bleed Envelope Subtraction:** Subtracts expected residual click energy around `scheduledClickTime + calibratedLatency` using the calibrated bleed profile—preserving on-beat guitar plucks that land at the exact same timestamp.
  * **Transient + Sustain Discrimination:** Distinguishes sustained guitar plucks (>150 ms decay) from ultra-short metronome clicks (<20 ms decay) via a 40 ms post-onset RMS check and a 70 ms refractory window.
* **Configurable Evaluation Grid & Difficulty Presets:** Match onsets against Beats, 8th Notes, Triplets, or 16th Notes with missed-beat tracking and presets (`Relaxed` ±30/60 ms, `Standard` ±20/45 ms, `Strict` ±12/25 ms).
* **Dual-Mode Scoring:** Tracks timing offset (ms early/late), jitter, and accuracy separately for **Clicks ON** bars vs. **Silent Drop-Out** bars.
* **Live Timing Feedback + Post-Session Scorecard:** Compact early/on-time/late indicator during play, plus full post-session scorecard and rush/drag chart on stop.
* **Progress Tracking:** Local storage via `IndexedDB` (with persistent storage request + JSON/CSV export and JSON backup import).

### Mobile Web UX
* **Android PWA Support:** Installable to Android Home Screen via `manifest.json` + Service Worker for offline use.
* **Screen Wake Lock:** Keeps screen active during practice sessions.

---

## 3. Tech Stack
* **Frontend Framework:** React + TypeScript + Vite for responsive state management.
* **Audio & DSP:** Native **Web Audio API** + **AudioWorklet** (runs DSP on a dedicated high-priority audio thread).
* **Storage:** `IndexedDB` (via `idb` wrapper) + `navigator.storage.persist()` + JSON/CSV export.
* **Styling:** Tailwind CSS (mobile-first, large touch targets for phone stands).
* **Testing:** Vitest for scheduler, DSP math, beat-matching, stats, and storage serialization tests.

---

## 4. Phased Implementation Plan

### Phase 1: Sample-Accurate Audio Engine
- [ ] Initialize `AudioContext` on user gesture with automatic suspension recovery.
- [ ] Implement the **Lookahead Scheduler** (Web Worker waking every 25 ms to schedule events 100 ms ahead on `AudioContext.currentTime`).
- [ ] Build Web Audio synthesizers for sound options with metadata tags (center frequency & duration) for downstream mic filtering:
  - *Digital Ping:* 2.5 kHz normal / 3.5 kHz accent (15 ms)
  - *Triangle / Bell:* 3.2 kHz normal / 4.4 kHz accent (20 ms)
  - *Woodblock:* 950 Hz normal / 1.3 kHz accent (15 ms)
  - *Rimshot:* 1.6 kHz filtered noise burst (12 ms)
- [ ] Implement Screen Wake Lock API integration.

### Phase 2: Auto-Calibration & Mic DSP Pipeline
- [ ] Request raw microphone stream (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`).
- [ ] Build **3-Stage Auto-Calibration Wizard**:
  - Measure 1.0 s ambient room noise floor (RMS).
  - Emit 4 mid-band probe clicks (notch bypassed) to calculate hardware round-trip latency (ms) with SNR validation and manual offset fine-tuning.
  - Emit 4 clicks of the active metronome sound (filters engaged) to record residual click bleed profile.
- [ ] Configure Web Audio filter graph ahead of `AudioWorklet` (bypassed in Headphone Mode):
  - `HighPassFilter (80 Hz)` → `Cascaded LowPassFilter (1500 Hz, 24 dB/oct)` → `Dynamic Notch Filter` (tuned to active Woodblock/Rimshot frequency).
- [ ] Build `AudioWorkletProcessor` for real-time onset detection:
  - Positive energy-flux spike detection above adaptive ambient noise threshold.
  - Bleed envelope subtraction around `scheduledClickTime + calibratedLatency` (audible clicks only).
  - 40 ms post-onset RMS check + 70 ms refractory period to isolate sustained guitar plucks.
  - Subtract calibrated round-trip latency from detected onset timestamp.

### Phase 3: Evaluation Engine & Analytics
- [ ] Match latency-corrected guitar onsets to nearest expected target in the configurable Evaluation Grid (`Beats`, `8ths`, `Triplets`, `16ths`) and mark unmatched targets as `Missed`.
- [ ] Classify hits using difficulty presets (Default Standard: *Tight* ≤ ±20 ms, *Good* ≤ ±45 ms, *Early/Late* > ±45 ms).
- [ ] Separate metrics into **Audible Bars** vs. **Drop-Out Bars** (mean drift in ms, standard deviation/jitter, hit accuracy %, drift slope).
- [ ] Build Post-Session Scorecard (rush vs. drag bias visualization + SVG bar timeline) and auto-save sessions to `IndexedDB`.
- [ ] Add JSON/CSV export and JSON import for manual backups.

### Phase 4: Metronome UI, Practice Sequencer & PWA Packaging
- [ ] Build BPM controls (slider, step buttons, direct input, Tap Tempo).
- [ ] Build Time Signature selector and interactive Beat Sequencer grid (cycle beat accents/mutes).
- [ ] Implement Count-In and Silent Drop-Out bar state machine.
- [ ] Sync visual beat indicator and compact Live Timing Meter to audio timestamps via `requestAnimationFrame`.
- [ ] Configure `manifest.json` (portrait orientation, icons, standalone display) and Service Worker via `vite-plugin-pwa` for offline caching.

### Phase 5: Android Field Testing (Manual)
- [ ] Field-test on Android Chrome across:
  - Acoustic vs. electric guitar (unplugged/amp).
  - Varying distances from phone speaker/mic.
  - Quiet vs. noisy room environments to tune onset sensitivity thresholds.

---

## 5. Folder Structure
```text
src/
    types.ts                  # Shared domain types & presets
    audio/
        scheduler-worker.ts   # 25 ms Web Worker lookahead ticker
        scheduler.ts          # Lookahead Web Audio clock & bar sequencer
        synthesizer.ts        # Metronome sound generators + frequency metadata
        dsp-math.ts           # Pure DSP onset/bleed/sustain math (unit-tested)
        onset-worklet.ts      # AudioWorkletProcessor for guitar onset detection
        mic-pipeline.ts       # Web Audio filter graph & AudioWorklet bridge
        calibration.ts        # 3-stage auto-latency, noise floor & bleed measurement
        wake-lock.ts          # Screen Wake Lock API integration
    evaluation/
        beat-matcher.ts       # Timestamp alignment, missed-beat & early/late scoring
        stats.ts              # Audible vs. drop-out drift & jitter calculations
    storage/
        db.ts                 # IndexedDB persistence & JSON/CSV export/import
    components/
        TempoControls.tsx
        AccentGrid.tsx
        DropOutConfig.tsx
        LiveTimingMeter.tsx
        CalibrationModal.tsx
        SessionScorecard.tsx
        SessionHistory.tsx
    App.tsx
```
