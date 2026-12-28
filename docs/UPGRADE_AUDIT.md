# Spectral Archeology — Forensic Upgrade Audit

## 1. Pre-Upgrade Reality vs. Original Intent (v0 Prototype)

**Original intent:** A three-layer dark-hardware Web Audio "audio mangler" (`AMBIENT`, `TRANSIENT`, `TEXTURE`) allowing drag-and-drop playback, creative degradation, and WAV export.

**Forensic findings in pre-upgrade repository:**

| Category | File & Line(s) | Finding |
| :--- | :--- | :--- |
| Security / Key Leakage | `vite.config.ts:13-16` | Bundled `process.env.API_KEY` and `process.env.GEMINI_API_KEY` into client JS despite zero Gemini API usage anywhere in the repo. |
| External CDN / Offline Failure | `index.html:7-10, 49-57` | Loaded Tailwind play CDN, Google Fonts, and `aistudiocdn.com` importmap externally; broke completely offline. |
| External Asset | `App.tsx:321` | Fetched background noise SVG from `grainy-gradients.vercel.app`. |
| Unneeded Permissions | `metadata.json:4-6` | Requested `"microphone"` permission with zero mic capture code. |
| Pseudoscience / Dead Stub | `types.ts:67-71`, `App.tsx:107` | Declared `rhythmStability // Consciousness detection`, permanently hardcoded to `0`. |
| Misleading Telemetry | `App.tsx:373-375` | Hardcoded `FREQ: 44.1kHz`, `BIT: 16-INT`, `LAYERS: 3` regardless of actual audio metadata. |
| Broken DSP (Random Updates) | `services/audioEngine.ts:605, 631` | `if (!curve || Math.random() > 0.95)` caused Gate and Bit Crush knobs to ignore ~95% of turns. |
| Broken DSP (Silent Overwrite) | `services/audioEngine.ts:153, 172` | `EUL` perturbation set `filter.type = 'peaking'` then immediately overwrote it with `'allpass'` synchronously. |
| Broken DSP (Wrong Param) | `services/audioEngine.ts:601-602` | `TRANSIENT` `postFilter.frequency` accidentally read `p3` instead of `p4`. |
| Broken DSP (Gain Clipping) | `services/audioEngine.ts:350-358, 638-641` | `TEXTURE` chopper modulated base gain `1.0` by bipolar `[-1, +1]`, spiking to `2.0` (+6 dB) instead of gating `[0, 1]`. |
| Dead Controls | `services/audioEngine.ts:186-207`, `components/LayerPanel.tsx` | Knobs P6/P7/P8, P11/P12, and `solo` had no connected DSP logic. |
| Missing Build/Test/Type Safety | `package.json`, `tsconfig.json` | No `strict: true`, no `@types/react`, no tests, no lint script, no CI, unused `audioEngine['audioBuffer']` bracket hack, raw DOM mutation in `handleExport`. |
| Stale Loop / GC Pressure | `App.tsx:118-131`, `components/Visualizer.tsx:87, 117, 201` | Continuous `requestAnimationFrame` loops while paused and 8× `new Uint8Array()` allocations per frame. |
| UI Bugs | `components/Scrubber.tsx:82, 95, 225`; `components/Knob.tsx` | Zero-duration `NaN`, unimplemented `SHIFT-CLICK TO RESET`, mouse-only knobs lacking keyboard/pointer accessibility. |

---

## 2. Round 1 Transformation

- **Stripped** `GEMINI_API_KEY` define bundling, Tailwind CDN, Google Fonts CDN, `aistudiocdn.com` importmap, Vercel noise asset, unnecessary microphone permission, and all legacy stub files (`App.tsx`, `index.tsx`, `types.ts`, `components/`, `services/`).
- **Engineered pure TypeScript DSP layer (`src/dsp/`)** compatible with both Vite browser builds and native Node.js 24 test execution (zero enums, explicit `.ts` extensions, zero external deps):
  - `fft.ts`: Cached iterative radix-2 Cooley–Tukey FFT / IFFT in `Float64`.
  - `windows.ts`: DFT-even periodic `hann`, `hamming`, `blackman`, `rectangular` windows + `verifyCola` and `equivalentNoiseBandwidth`.
  - `stft.ts`: Centered WOLA STFT/ISTFT, quantile/RMS noise-profile estimator, Hermitian symmetry enforcement.
  - `features.ts`: Scientifically rigorous RMS/dBFS, Peak, Crest Factor, DC offset, ZCR, Spectral Centroid, Bandwidth, 85% Rolloff, Wiener Flatness, Shannon Entropy, parabolic peak interpolation, dual `f0` estimators (NACF + 4-harmonic HPS), SNR proxy, and spectral-flux onset density.
  - `processors.ts`: Non-destructive Spectral Gate, Fossil Bandpass + Harmonic Comb Isolator + zero-phase (`filtfilt`) 50/60 Hz biquad hum notch cascade, deterministic Tape/Vinyl Degrade (Hermite wow/flutter, biased `tanh` saturation, ZOH decimation, bit-depth quantization w/ TPDF dither, seeded crackle & pink hiss), Spectral Freeze, and 8-band log-spaced STFT Q-Mask painter.
  - `specimens.ts`: 5 deterministic built-in Excavation Specimens.
  - `wav.ts`: 16-bit and 24-bit signed little-endian RIFF/WAVE encoder + parser/decoder.
  - `colormaps.ts`: `obsidian-amber`, `viridis`, `magma`, and `cyanotype` 256-entry LUTs.
  - `report.ts`: Versioned JSON Forensic Report (with FNV-1a fingerprint) & XML-escaped vector SVG Spectrogram Snapshot.
- **Built sample-accurate Web Audio player (`src/audio/player.ts`)** with synchronized Dry / Wet / Residual crossfade buses and clean lifecycle management.
- **Crafted obsidian-and-amber studio UI (`src/styles/studio.css`, `src/components/*`, `src/App.tsx`)** with zero external dependencies, accessible `role="slider"` rotary knobs, high-DPI STFT spectrogram with live cursor inspector & split compare, FFT slice panel, waveform scrubber, telemetry deltas, keyboard shortcuts, and 5 export actions.
- **Added branding & infrastructure:** `public/favicon.svg`, `docs/assets/banner.svg`, `LICENSE` (MIT, Aaron Blevens `ablevens76`), `eslint.config.js`, `.github/workflows/ci.yml` (`node-version: "24"`), and `README.md`.

### Bugs Caught During Initial Round 1 Test Run
1. `applyTapeDegrade` applied TPDF dither *after* ZOH sample-and-hold decimation, breaking flat decimated staircases; moved quantization inside the held sample latch (more physically faithful!).
2. `encodeWav` / `decodeWavPcm` 16-bit round-trip tolerance accounted for asymmetric signed integer full-scale (`+32767` vs `-32768`, max 1.5 LSB).
3. **Critical DSP catch:** Original STFT-only 60 Hz notch (`bw = 3.5 Hz`) missed adjacent FFT bins at `22050 Hz / 2048` (`Δf = 10.77 Hz`), yielding `0.0 dB` attenuation! Replaced with a **zero-phase forward–backward (`filtfilt`) RBJ biquad notch cascade (`Q = 14`)** before STFT profiling so hum suppression exceeds `> 25 dB` independent of FFT size or sample rate.

---

## 3. Critique 1 & Round 2 Hardening

Adversarial review across Domain PhD, Senior Dev, Security, UX/Consumer, and Engineering Manager lenses identified and resolved:

1. **Track-Switch Buffer Race (`src/App.tsx`):** Storing `trackId` inside `pipelineState` prevents briefly pairing Track B's dry audio with Track A's stale wet/residual buffers during the 35 ms debounce window.
2. **Phase-Vocoder Freeze Coherence (`src/dsp/processors.ts`):** Added nominal per-hop phase advance (`2π * k * hopSize / fftSize`) in `applyFreezeAndMaskSTFT` so zero-smear frozen tones sustain smoothly instead of pulsing at the hop rate.
3. **Real-World DAW WAV Compatibility (`src/dsp/wav.ts`):** Upgraded `parseWavHeader` from fixed byte offsets to a bounded RIFF subchunk walker (`fmt `, `data`, skipping `JUNK`/`LIST`/`bext` metadata chunks safely) and verified `NaN`/overflow clamping.
4. **Split-Mode Feature Overlay Clipping (`src/components/SpectrogramCanvas.tsx`):** In Split compare mode, Dry feature traces (`Centroid`, `Rolloff`, `f0`) now clip cleanly to the Dry side and Wet traces to the Wet side.
5. **Fossil Filter Range Guard (`src/components/ProcessorRack.tsx`):** Auto-clamps `lowCutHz <= highCutHz - 20` on knob interaction so UI readouts always match applied DSP curves.
6. **Keyboard Accessibility (`src/components/ProcessorRack.tsx`):** Upgraded every 8-band Q-Mask bar to `role="slider"` with `tabIndex={0}` and arrow-key adjustments.
7. **Allocation & Code Cleanliness:** Removed redundant `Array.from(...).reduce(...)` allocations inside `estimatePitchHPS` (`src/dsp/features.ts`) and simplified the `freqScale` toggle ternary (`src/App.tsx`).
8. **Expanded Test Coverage (`tests/dsp.test.ts`):** Added tests for `JUNK`-chunk WAV parsing, `NaN`/overflow clamping, harmonic comb isolation (`> 18 dB` on-harmonic vs off-harmonic), and sustained phase-coherent Spectral Freeze tail RMS (`> 0.15`).

---

## 4. Verification Status

Executed on Windows PowerShell 5.1 with Node `v24.22.1`, npm `11.19.1`, TypeScript `5.8.2`, ESLint `9.39.5`, Vite `6.4.6` — see Round 2 re-verification results in the final report (all checks green, zero errors, zero warnings).
