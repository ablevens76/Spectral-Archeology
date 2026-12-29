<div align="center">
  <img src="docs/assets/banner.svg" alt="Spectral Archeology — 100% Offline STFT Forensics & Resynthesis Lab" width="100%" />

  <br />

  ![Tests](https://img.shields.io/badge/tests-13%2F13%20passing-10b981?style=flat-square)
  ![TypeScript](https://img.shields.io/badge/TypeScript-5.8%20strict-3178c6?style=flat-square)
  ![Offline](https://img.shields.io/badge/offline-100%25%20client--side-f59e0b?style=flat-square)
  ![Zero API Keys](https://img.shields.io/badge/API%20keys-none%20required-22d3ee?style=flat-square)
  ![License: MIT](https://img.shields.io/badge/license-MIT-94a3b8?style=flat-square)

  **A scientifically honest, 100% offline Web Audio Spectral Forensics, Tape/Vinyl Archaeology & STFT Resynthesis Lab.**

  *Zero cloud APIs · Zero CDN scripts · Zero external fonts · Pure TypeScript radix-2 FFT / WOLA STFT DSP.*
</div>

---

## Why This Exists

`Spectral-Archeology` started as an AI Studio UI prototype with hardcoded `44.1kHz` labels, CDN importmaps, unused `GEMINI_API_KEY` bundling, a pseudoscientific *"Consciousness detection"* metric stub, and waveshapers that randomly updated ~5% of the time (`Math.random() > 0.95`).

**Version 2.0 rebuilds it from the DSP bedrock up** into a genuine browser-based acoustic forensics and creative resynthesis instrument — running identically offline with drag-and-drop audio files **or** five built-in synthetic *Excavation Specimens* ready in under a second.

---

## Architecture

```mermaid
flowchart LR
    subgraph Input["1. Local Audio Intake"]
        F["Drag & Drop WAV/MP3/OGG/FLAC"] --> DEC["Web Audio decodeAudioData"]
        S["5 Synthetic Excavation Specimens"] --> BUF["Float32 Channel Buffers"]
        DEC --> BUF
    end

    subgraph DSP["2. Pure TypeScript DSP Engine (src/dsp/)"]
        BUF --> NOTCH["Zero-Phase 50/60 Hz Biquad Hum Notch"]
        NOTCH --> STFT["Radix-2 FFT + Periodic WOLA STFT"]
        STFT --> GATE["Spectral Gate / Noise-Print Excavation"]
        GATE --> FOSSIL["Fossil Bandpass + Harmonic Comb Isolator"]
        FOSSIL --> FREEZE["Phase-Vocoder Freeze + 8-Band Q-Mask"]
        FREEZE --> ISTFT["WOLA ISTFT (< 1e-10 round-trip)"]
        ISTFT --> TAPE["Tape/Vinyl: Hermite Wow/Flutter, Tanh, Crush, TPDF, Crackle"]
    end

    subgraph Out["3. Analysis, Monitor & Export"]
        TAPE --> ABR["Sample-Accurate A/B/R Crossfade (Dry / Wet / Residual)"]
        TAPE --> FEAT["Centroid, Rolloff, Wiener Flatness, Entropy, f0 (NACF + HPS), Flux"]
        TAPE --> SPEC["High-DPI STFT Spectrogram + Split Diff + FFT Slice"]
        TAPE --> EXP["16/24-bit PCM WAV · Residual WAV · Vector SVG · Forensic JSON"]
    end
```

---

## Quickstart (100% Local & Offline)

**Prerequisites:** Node.js `>= 22.18` (CI verifies on Node `24`)

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (defaults to `http://127.0.0.1:5173`). No `.env` file, no API key, and no internet connection required after install.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm test` | Runs pure-Node DSP unit tests (`node --test tests/*.test.ts`) verifying FFT/ISTFT error, Parseval energy conservation, COLA window identities, spectral math, gating, 60 Hz hum notch, harmonic isolation, phase-coherent freeze, and 16/24-bit WAV RIFF parsing/encoding |
| `npm run typecheck` | Strict TypeScript validation (`tsc --noEmit`) |
| `npm run lint` | ESLint 9 flat-config audit (`eslint .`) |
| `npm run build` | Production static bundle in `dist/` (relative `base: './'` for clean static hosting) |
| `npm run preview` | Serves the production build locally |

---

## Key Features

### Built-In Excavation Specimens (Zero Files Needed)
1. **Degraded Vinyl Formant** — Synthetic `/a/-/e/-/i/-/o/` vowel formants buried beneath 60 Hz mains hum + harmonics, tape hiss, and deterministic vinyl pops.
2. **Inharmonic Bronze Bell** — Metallic additive strike bell (`1.0, 2.0, 2.756, 4.07, 5.404, 6.82` partials) with decaying noise floor.
3. **Logarithmic Swept Chirp** — Precision `70 Hz → 7.5 kHz` log sweep with a quiet 2nd-harmonic ghost reflection.
4. **AM Mystery Transmission** — Pulsing Morse-like AM envelope on a `2.1 kHz` carrier plus a faint hidden `5.6 / 6.05 kHz` FSK beacon buried in band noise.
5. **Tape-Loop Chord Drift** — Warm detuned electric-piano triad progression (`Am9 → Fmaj7 → Dm9`) designed for Spectral Freeze and Cassette Warp.

### Real Spectral Forensics & Display
- **High-DPI STFT Spectrogram** with offscreen `ImageData` caching for instant switching across **Obsidian Amber**, **Viridis** (colorblind-safe), **Magma**, and **Cyanotype** colormaps.
- **Dry / Wet / Interactive Split-Swipe Compare** (even clips Centroid, Rolloff, and `f0` overlays separately on each side of the divider!).
- **Linear / Log Frequency Axis** + adjustable `45–105 dB` dynamic range + `512 / 1024 / 2048` FFT sizes + DFT-even periodic **Hann / Hamming / Blackman** windows.
- **Live Cursor Inspector** showing exact `Time (s)`, `Frequency (Hz)`, **musical note + cents offset**, and `dBFS` magnitude.
- **Instantaneous FFT Slice Panel** comparing Dry (dashed slate), Wet (amber), Gate Threshold curve (magenta), and Fossil Filter response (cyan).
- **Real Acoustic Telemetry (Dry vs Wet + Deltas):** Spectral Centroid, 85% Rolloff, Wiener Entropy (Flatness), Shannon Spectral Entropy, Dominant Peak (sub-bin parabolic interpolation), Dual Fundamental `f0` (Normalized Autocorrelation + 4-harmonic HPS with confidence), RMS / Crest Factor, Estimated SNR Proxy, Spectral-Flux Transient Density, and Zero-Crossing Rate.

### Non-Destructive DSP Rack & A/B/R Bus
- **01 · Spectral Gate:** Auto 20th-percentile bin profiler **or** drag-capture a custom Noise Print directly on the spectrogram; smoothstep soft-knee attenuation + temporal smoothing kills musical noise.
- **02 · Fossil Filter:** Smooth log-frequency bandpass taper, **zero-phase forward–backward (`filtfilt`) 50/60 Hz AC mains hum harmonic notch cascade**, and a harmonic comb isolator (keep or reject integer multiples of `f0`, with one-click detected pitch lock).
- **03 · Tape / Vinyl Degrade:** Cubic Hermite fractional-delay capstan wow & flutter, biased `tanh` tape saturation, sample-and-hold decimation + mid-tread bit-depth reduction (`2–24 bit`) with optional **TPDF dither**, and deterministic Mulberry32-seeded vinyl crackle & pink-tinted hiss.
- **04 · Freeze & 8-Band Q-Mask:** Phase-vocoder-coherent spectral freeze (preserves nominal hop phase advance at zero smear, plus optional phase randomization & shimmer drift) and a real keyboard-accessible 8-band log-spaced STFT gain mask painter.
- **Sample-Accurate Dry / Wet / Residual Monitor:** Three synchronized Web Audio buses let you seamlessly crossfade Dry (`1`), Wet (`2`), and exact **`Dry − Wet` Residual ("Ghost Print") (`3`)** with optional RMS loudness matching!

### Client-Side Exports
- **16-bit PCM WAV** (TPDF-dithered) & **24-bit PCM WAV** (full 3-byte signed little-endian packing)
- **Residual 16-bit WAV** (export the exact hum/hiss/artifacts removed!)
- **Standalone Vector SVG Spectrogram Snapshot** (labeled axes, colorbar legend, centroid overlay, XML-escaped metadata)
- **Versioned Forensic JSON Report** (`spectral-archeology/forensic-report@2.0` with deterministic FNV-1a buffer fingerprint, analysis config, dry/wet metrics, and deltas)

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `1` / `2` / `3` | Switch Dry / Wet / Residual monitor bus |
| `R` | Reset DSP rack to neutral unity |
| `?` | Toggle Lab Guide modal |
| `Esc` | Close Archive drawer or modal |
| Knobs & Q-Mask bars | Drag vertically (`Shift` = fine), Arrow keys, `Home` / `End`, double-click knob to reset |

---

## Hidden High-Leverage Uses

- **Power-Grid Forensics (50 vs 60 Hz):** Inspect quiet room-tone lead-ins to identify EU/UK (50 Hz) vs North American (60 Hz) mains contamination and verify notch suppression with the Residual bus.
- **Documentation-Ready Spectrogram Figures:** Export crisp, infinitely scalable SVG spectrograms and machine-readable JSON reports for audio-engineering writeups, synth patch libraries, or DSP coursework.
- **Reproducible Sound Design & Texture Foley:** Deterministic Mulberry32 seeds guarantee that cassette warps, vinyl dust, and frozen chord drones render bit-identically across sessions and exports.
- **DSP Teaching Sandbox:** Toggle Hann/Hamming/Blackman windows and FFT sizes while watching side-lobe leakage, bin resolution ($\Delta f = f_s / N$), and Wiener entropy respond in real time.

---

## Scientific Notes & Mathematical Verification

- **FFT & Parseval:** Iterative radix-2 Cooley–Tukey FFT in `Float64`; verified `< 1e-10` round-trip error and `< 1e-12` relative Parseval energy error.
- **COLA & WOLA Reconstruction:** DFT-even periodic windows guarantee exact Constant Overlap-Add at 50% / 75% overlap; Weighted Overlap-Add ISTFT achieves `< 1e-10` round-trip error across the entire buffer including edges.
- **Wiener Entropy (Spectral Flatness):** Computed as $\frac{\exp\left(\frac{1}{K}\sum \ln P_k\right)}{\frac{1}{K}\sum P_k} \in [0, 1]$ (`~0` pure sinusoid, `~1` broadband white noise).
- **WAV Compatibility:** `encodeWav` and `decodeWavPcm` support canonical 16/24-bit signed LE PCM and safely walk non-audio chunks (`JUNK`, `LIST`, `bext`) while clamping non-finite or over-range samples.

---

## Credits

- **Author:** Aaron Blevens ([`ablevens76`](https://github.com/ablevens76))
- **Upgraded with:** Google Antigravity
- **Audit Log:** See [docs/UPGRADE_AUDIT.md](docs/UPGRADE_AUDIT.md) for the forensic v0 → Round 1 → Critique 1 → Round 2 transformation record.
- **License:** [MIT](LICENSE)
