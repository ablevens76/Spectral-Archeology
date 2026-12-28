/**
 * Non-destructive "Archaeology & Mangler" offline DSP processors.
 *
 * Every processor is pure, deterministic (seeded mulberry32 PRNG), operates on
 * Float32/Float64 buffers or complex STFT tensors, and supports exact A/B
 * dry/wet comparison and residual ("ghost print") auditioning.
 */

import {
  cloneComplexFrames,
  computeISTFT,
  computeSTFT,
  enforceHermitianSymmetry,
  estimateNoiseProfile,
  type STFTResult,
} from './stft.ts';
import type { WindowType } from './windows.ts';

export interface SpectralGateParams {
  enabled: boolean;
  /** Threshold in dB above the estimated per-bin noise profile */
  thresholdDb: number;
  /** Maximum attenuation applied to sub-threshold bins (negative or positive dB magnitude) */
  reductionDb: number;
  /** Soft-knee transition width in dB */
  kneeDb: number;
  /** Temporal gain smoothing [0..0.95] to suppress musical noise */
  smoothing: number;
  /** Use custom captured noise region if present */
  useCustomNoisePrint: boolean;
  noiseStartSec: number;
  noiseEndSec: number;
  /** Frequency band focus for gating [minHz, maxHz] */
  lowFocusHz: number;
  highFocusHz: number;
}

export interface FossilFilterParams {
  enabled: boolean;
  lowCutHz: number;
  highCutHz: number;
  /** Smooth cosine taper slope width in octaves [0.05..1.5] */
  slopeOctaves: number;
  humNotchMode: 'off' | '50' | '60';
  humNotchDepthDb: number;
  humNotchHarmonics: number; // 1..8
  harmonicIsolatorEnabled: boolean;
  fundamentalHz: number;
  harmonicBandwidthHz: number;
  /** 0 = keep fundamental+harmonics, 1 = reject harmonics (invert) */
  harmonicReject: boolean;
}

export interface TapeDegradeParams {
  enabled: boolean;
  /** Wow depth in cents/pitch equivalent mapped to delay modulation [0..1] */
  wowDepth: number;
  wowRateHz: number;
  /** Flutter depth [0..1] */
  flutterDepth: number;
  flutterRateHz: number;
  /** Soft tanh saturation drive [0..1] */
  saturation: number;
  /** DC bias asymmetry introduced before tanh [0..0.35] */
  tapeBias: number;
  /** Bit depth quantization [2..24] */
  bitDepth: number;
  /** Apply triangular PDF dither before quantization */
  dither: boolean;
  /** Sample-and-hold decimation factor [1..32] */
  decimateFactor: number;
  /** Deterministic vinyl crackle density [0..1] */
  crackle: number;
  /** Deterministic pink-tinted tape hiss [0..1] */
  hiss: number;
  seed: number;
}

export interface SpectralFreezeParams {
  enabled: boolean;
  /** Freeze anchor timestamp as normalized position [0..1] */
  anchorNorm: number;
  /** Wet blend [0..1] */
  mix: number;
  /** Phase randomization / smear amount [0..1] */
  phaseSmear: number;
  /** Subtle spectral pitch/phase drift [0..1] */
  shimmer: number;
  /** 8-band real STFT magnitude/quantization mask (1.0 = full keep, 0.0 = attenuate) */
  qMaskEnabled: boolean;
  qMaskTable: number[]; // length 8, each in [0..1]
  seed: number;
}

export interface ArchaeologyRackParams {
  fftSize: number;
  hopSize: number;
  windowType: WindowType;
  gate: SpectralGateParams;
  fossil: FossilFilterParams;
  tape: TapeDegradeParams;
  freeze: SpectralFreezeParams;
  /** Match wet RMS to dry RMS for loudness-neutral A/B evaluation */
  loudnessMatch: boolean;
  /** Soft-limit peaks above 0.99 to prevent integer clipping on export */
  softLimit: boolean;
}

export interface PipelineStageMetric {
  id: string;
  label: string;
  enabled: boolean;
  durationMs: number;
}

export interface PipelineOutput {
  wetChannels: Float32Array[];
  residualChannels: Float32Array[];
  dryMono: Float32Array;
  wetMono: Float32Array;
  residualMono: Float32Array;
  wetStft: STFTResult;
  stages: PipelineStageMetric[];
  peakWet: number;
  clippedSamples: number;
  rmsMatchGain: number;
  totalDurationMs: number;
  noiseProfileBins: Float64Array | null;
}

export const DEFAULT_Q_MASK: number[] = [1, 1, 1, 1, 1, 1, 1, 1];

export function createNeutralParams(): ArchaeologyRackParams {
  return {
    fftSize: 1024,
    hopSize: 256,
    windowType: 'hann',
    gate: {
      enabled: false,
      thresholdDb: 8,
      reductionDb: 24,
      kneeDb: 6,
      smoothing: 0.65,
      useCustomNoisePrint: false,
      noiseStartSec: 0,
      noiseEndSec: 0.35,
      lowFocusHz: 20,
      highFocusHz: 22050,
    },
    fossil: {
      enabled: false,
      lowCutHz: 40,
      highCutHz: 18000,
      slopeOctaves: 0.35,
      humNotchMode: 'off',
      humNotchDepthDb: 36,
      humNotchHarmonics: 5,
      harmonicIsolatorEnabled: false,
      fundamentalHz: 220,
      harmonicBandwidthHz: 28,
      harmonicReject: false,
    },
    tape: {
      enabled: false,
      wowDepth: 0.0,
      wowRateHz: 0.55,
      flutterDepth: 0.0,
      flutterRateHz: 6.2,
      saturation: 0.0,
      tapeBias: 0.0,
      bitDepth: 24,
      dither: false,
      decimateFactor: 1,
      crackle: 0.0,
      hiss: 0.0,
      seed: 1976,
    },
    freeze: {
      enabled: false,
      anchorNorm: 0.35,
      mix: 0.65,
      phaseSmear: 0.45,
      shimmer: 0.15,
      qMaskEnabled: false,
      qMaskTable: [...DEFAULT_Q_MASK],
      seed: 2037,
    },
    loudnessMatch: false,
    softLimit: true,
  };
}

export interface ArchaeologyPreset {
  id: string;
  name: string;
  badge: string;
  description: string;
  params: ArchaeologyRackParams;
}

export const ARCHAEOLOGY_PRESETS: ArchaeologyPreset[] = [
  {
    id: 'neutral',
    name: 'Neutral Dry',
    badge: 'BYPASS',
    description: 'Clean unity pass-through for baseline spectral inspection.',
    params: createNeutralParams(),
  },
  {
    id: 'tape-dehiss',
    name: 'Gentle Tape De-Hiss',
    badge: 'RESTORE',
    description: '20th-percentile noise-floor gate with smooth attack/release to lift hiss.',
    params: {
      ...createNeutralParams(),
      gate: {
        ...createNeutralParams().gate,
        enabled: true,
        thresholdDb: 9,
        reductionDb: 26,
        kneeDb: 8,
        smoothing: 0.72,
      },
    },
  },
  {
    id: 'hum-excavate-60',
    name: '60 Hz Forensic Excavate',
    badge: 'FORENSIC',
    description: 'Strips 60 Hz AC mains hum harmonics, sub-rumble, and broadband vinyl floor.',
    params: {
      ...createNeutralParams(),
      fossil: {
        ...createNeutralParams().fossil,
        enabled: true,
        lowCutHz: 95,
        highCutHz: 8500,
        slopeOctaves: 0.25,
        humNotchMode: '60',
        humNotchDepthDb: 42,
        humNotchHarmonics: 6,
      },
      gate: {
        ...createNeutralParams().gate,
        enabled: true,
        thresholdDb: 11,
        reductionDb: 30,
        kneeDb: 6,
        smoothing: 0.68,
      },
    },
  },
  {
    id: 'harmonic-ghost',
    name: 'Harmonic Ghost Isolate',
    badge: 'ISOLATE',
    description: 'Comb-isolates integer overtones around 220 Hz to surface hidden pitched content.',
    params: {
      ...createNeutralParams(),
      fossil: {
        ...createNeutralParams().fossil,
        enabled: true,
        lowCutHz: 150,
        highCutHz: 9000,
        slopeOctaves: 0.3,
        harmonicIsolatorEnabled: true,
        fundamentalHz: 220,
        harmonicBandwidthHz: 24,
        harmonicReject: false,
      },
    },
  },
  {
    id: 'cassette-1978',
    name: '1978 Cassette Warp',
    badge: 'ANALOG',
    description: 'Capstan wow/flutter, biased tape saturation, subtle hiss, and vinyl dust.',
    params: {
      ...createNeutralParams(),
      fossil: {
        ...createNeutralParams().fossil,
        enabled: true,
        lowCutHz: 110,
        highCutHz: 6800,
        slopeOctaves: 0.45,
      },
      tape: {
        ...createNeutralParams().tape,
        enabled: true,
        wowDepth: 0.42,
        wowRateHz: 0.62,
        flutterDepth: 0.28,
        flutterRateHz: 5.8,
        saturation: 0.45,
        tapeBias: 0.09,
        bitDepth: 16,
        dither: true,
        decimateFactor: 1,
        crackle: 0.28,
        hiss: 0.22,
        seed: 1978,
      },
    },
  },
  {
    id: 'frozen-cathedral',
    name: 'Frozen Cathedral Drone',
    badge: 'TEXTURE',
    description: 'Freezes a single STFT frame with randomized phase smear and harmonic drift.',
    params: {
      ...createNeutralParams(),
      freeze: {
        enabled: true,
        anchorNorm: 0.32,
        mix: 0.85,
        phaseSmear: 0.85,
        shimmer: 0.35,
        qMaskEnabled: true,
        qMaskTable: [0.65, 0.9, 1.0, 0.95, 0.85, 0.7, 0.45, 0.25],
        seed: 2037,
      },
    },
  },
  {
    id: 'broadcast-crush',
    name: '8-Bit Broadcast Loss',
    badge: 'MANGLER',
    description: 'Telecom band-limit, 6-bit TPDF-dithered quantization, and 4x ZOH decimation.',
    params: {
      ...createNeutralParams(),
      fossil: {
        ...createNeutralParams().fossil,
        enabled: true,
        lowCutHz: 260,
        highCutHz: 3800,
        slopeOctaves: 0.2,
      },
      tape: {
        ...createNeutralParams().tape,
        enabled: true,
        wowDepth: 0.08,
        wowRateHz: 1.1,
        flutterDepth: 0.14,
        flutterRateHz: 8.5,
        saturation: 0.3,
        tapeBias: 0.02,
        bitDepth: 6,
        dither: true,
        decimateFactor: 4,
        crackle: 0.15,
        hiss: 0.08,
        seed: 8086,
      },
      freeze: {
        ...createNeutralParams().freeze,
        qMaskEnabled: true,
        qMaskTable: [0.05, 0.35, 1.0, 1.0, 0.9, 0.55, 0.2, 0.0],
      },
    },
  },
];

/** Fast deterministic seeded PRNG (Mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes a smooth soft-knee spectral gate gain in [minGain, 1.0].
 */
export function computeGateGain(
  magnitude: number,
  noiseMag: number,
  thresholdDb: number,
  reductionDb: number,
  kneeDb: number,
): number {
  const minGain = Math.pow(10, -Math.abs(reductionDb) / 20);
  const safeNoise = Math.max(noiseMag, 1e-12);
  const snrDb = 20 * Math.log10(Math.max(magnitude, 1e-12) / safeNoise);
  const halfKnee = Math.max(0.5, kneeDb * 0.5);

  if (snrDb >= thresholdDb + halfKnee) return 1.0;
  if (snrDb <= thresholdDb - halfKnee) return minGain;
  const frac = (snrDb - (thresholdDb - halfKnee)) / (2 * halfKnee);
  // Smooth cubic Hermite ramp (smoothstep)
  const smooth = frac * frac * (3 - 2 * frac);
  return minGain + (1 - minGain) * smooth;
}

/**
 * Applies STFT-domain spectral gate / noise-floor excavation directly onto a cloned STFT.
 */
export function applySpectralGateSTFT(
  stft: STFTResult,
  params: SpectralGateParams,
): { real: Float64Array; imag: Float64Array; noiseProfile: Float64Array } {
  const { real, imag } = cloneComplexFrames(stft);
  const { numFrames, numBins, fftSize, frequencies, magnitudes } = stft;
  const noiseProfile = params.useCustomNoisePrint
    ? estimateNoiseProfile(stft, params.noiseStartSec, params.noiseEndSec)
    : estimateNoiseProfile(stft, undefined, undefined, 0.2);

  if (!params.enabled) {
    return { real, imag, noiseProfile };
  }

  const alpha = Math.max(0, Math.min(0.95, params.smoothing));
  const prevGain = new Float64Array(numBins).fill(1.0);
  const lowF = Math.min(params.lowFocusHz, params.highFocusHz);
  const highF = Math.max(params.lowFocusHz, params.highFocusHz);

  for (let m = 0; m < numFrames; m++) {
    const cOff = m * fftSize;
    const mOff = m * numBins;
    for (let k = 0; k < numBins; k++) {
      const f = frequencies[k];
      let targetGain = 1.0;
      if (f >= lowF && f <= highF) {
        targetGain = computeGateGain(
          magnitudes[mOff + k],
          noiseProfile[k],
          params.thresholdDb,
          params.reductionDb,
          params.kneeDb,
        );
      }
      const smoothed = m === 0 ? targetGain : alpha * prevGain[k] + (1 - alpha) * targetGain;
      prevGain[k] = smoothed;
      real[cOff + k] *= smoothed;
      imag[cOff + k] *= smoothed;
    }
    enforceHermitianSymmetry(real, imag, cOff, fftSize);
  }

  return { real, imag, noiseProfile };
}

/**
 * Zero-phase (forward-backward filtfilt) RBJ biquad notch cascade for surgical
 * 50/60 Hz AC mains hum + harmonic removal regardless of STFT bin spacing.
 */
export function applyHumNotchZeroPhase(
  input: Float64Array,
  sampleRate: number,
  humBaseHz: number,
  harmonics: number,
  depthDb: number,
): Float64Array {
  const n = input.length;
  if (n < 4 || humBaseHz <= 0 || depthDb <= 0.1) return new Float64Array(input);
  const out = new Float64Array(input);
  const tmp = new Float64Array(n);
  const count = Math.max(1, Math.min(8, Math.round(harmonics)));
  const maxFreq = sampleRate * 0.45;
  // Q=14 (~4.3 Hz BW at 60 Hz) settles quickly and tracks real-world mains drift
  const q = 14;

  for (let h = 1; h <= count; h++) {
    const f0 = humBaseHz * h;
    if (f0 >= maxFreq) break;
    const w0 = (2 * Math.PI * f0) / sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    const b0 = 1 / a0;
    const b1 = (-2 * cosW0) / a0;
    const b2 = 1 / a0;
    const a1 = (-2 * cosW0) / a0;
    const a2 = (1 - alpha) / a0;

    // Blend controlled notch depth (0 = dry, 1 = full deep notch)
    const wet = Math.min(1, 1 - Math.pow(10, -Math.abs(depthDb) / 20));

    // Forward pass (Direct Form II Transposed)
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < n; i++) {
      const x = out[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      tmp[i] = y;
    }

    // Backward pass for exact zero-phase cancellation
    z1 = 0;
    z2 = 0;
    for (let i = n - 1; i >= 0; i--) {
      const x = tmp[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      out[i] = (1 - wet) * out[i] + wet * y;
    }
  }
  return out;
}

/**
 * Computes per-bin frequency response multiplier for the Fossil Filter,
 * AC mains hum harmonic notch comb (for preview curve), and optional harmonic isolator.
 */
export function buildFossilGainCurve(
  frequencies: Float32Array,
  params: FossilFilterParams,
): Float64Array {
  const numBins = frequencies.length;
  const curve = new Float64Array(numBins).fill(1.0);
  if (!params.enabled) return curve;

  const lowCut = Math.max(5, params.lowCutHz);
  const highCut = Math.max(lowCut + 20, params.highCutHz);
  const slope = Math.max(0.05, params.slopeOctaves);

  const humBase = params.humNotchMode === '50' ? 50 : params.humNotchMode === '60' ? 60 : 0;
  const humMinGain = Math.pow(10, -Math.abs(params.humNotchDepthDb) / 20);
  const numHumHarmonics = Math.max(1, Math.min(8, Math.round(params.humNotchHarmonics)));
  const binWidth = numBins > 1 ? Math.max(1, frequencies[1] - frequencies[0]) : 10;

  for (let k = 0; k < numBins; k++) {
    const f = frequencies[k];
    let g = 1.0;

    // Smooth log-frequency high-pass taper
    if (f <= 0) {
      g = lowCut > 10 ? 0 : 1;
    } else {
      const octBelow = Math.log2(lowCut / f);
      if (octBelow > 0) {
        if (octBelow >= slope) {
          g = 0;
        } else {
          const x = octBelow / slope;
          g *= 0.5 * (1 + Math.cos(Math.PI * x));
        }
      }
      // Smooth log-frequency low-pass taper
      const octAbove = Math.log2(f / highCut);
      if (octAbove > 0) {
        if (octAbove >= slope) {
          g = 0;
        } else {
          const x = octAbove / slope;
          g *= 0.5 * (1 + Math.cos(Math.PI * x));
        }
      }
    }

    // 50 / 60 Hz mains hum harmonic notch comb preview (bin-aware width)
    if (humBase > 0 && f > 0) {
      let notchMult = 1.0;
      for (let h = 1; h <= numHumHarmonics; h++) {
        const center = humBase * h;
        const bw = Math.max(binWidth * 1.15, center * 0.04);
        const dist = Math.abs(f - center);
        if (dist < bw) {
          const notchShape = Math.cos((Math.PI * 0.5 * dist) / bw);
          const atten = 1 - (1 - humMinGain) * notchShape * notchShape;
          if (atten < notchMult) notchMult = atten;
        }
      }
      g *= notchMult;
    }

    // Harmonic isolator (keeps or rejects integer multiples k * f0)
    if (params.harmonicIsolatorEnabled && params.fundamentalHz >= 25 && f > 0) {
      const f0 = params.fundamentalHz;
      const bw = Math.max(4, params.harmonicBandwidthHz);
      const nearestH = Math.max(1, Math.round(f / f0));
      const dist = Math.abs(f - nearestH * f0);
      const halfBw = bw * 0.5;
      let comb = 0.04; // -28 dB floor between harmonics
      if (dist <= halfBw) {
        const u = dist / halfBw;
        comb = 0.04 + 0.96 * (0.5 * (1 + Math.cos(Math.PI * u)));
      }
      g *= params.harmonicReject ? 1.0 - comb + 0.04 : comb;
    }

    curve[k] = g;
  }

  return curve;
}

export function applyFossilFilterSTFT(
  real: Float64Array,
  imag: Float64Array,
  stft: STFTResult,
  params: FossilFilterParams,
): Float64Array {
  // Hum notch is applied at exact sample precision via zero-phase biquad cascade
  // before STFT analysis; exclude hum notches here to avoid redundant wide-bin dip.
  const curve = buildFossilGainCurve(stft.frequencies, { ...params, humNotchMode: 'off' });
  if (!params.enabled) return curve;

  const { numFrames, numBins, fftSize } = stft;
  for (let m = 0; m < numFrames; m++) {
    const cOff = m * fftSize;
    for (let k = 0; k < numBins; k++) {
      const g = curve[k];
      real[cOff + k] *= g;
      imag[cOff + k] *= g;
    }
    enforceHermitianSymmetry(real, imag, cOff, fftSize);
  }
  return curve;
}

/**
 * Applies Spectral Freeze / Phase-Smear texture synthesis AND/OR the 8-band
 * real STFT Q-Mask painter directly in the frequency domain.
 */
export function applyFreezeAndMaskSTFT(
  real: Float64Array,
  imag: Float64Array,
  stft: STFTResult,
  params: SpectralFreezeParams,
): void {
  const { numFrames, numBins, fftSize, frequencies, sampleRate } = stft;
  const rng = mulberry32(params.seed);

  if (params.enabled && params.mix > 0.001 && numFrames > 0) {
    const anchorFrame = Math.min(
      numFrames - 1,
      Math.max(0, Math.round(params.anchorNorm * (numFrames - 1))),
    );
    const aOff = anchorFrame * fftSize;
    const anchorMag = new Float64Array(numBins);
    const anchorPhase = new Float64Array(numBins);
    for (let k = 0; k < numBins; k++) {
      anchorMag[k] = Math.hypot(real[aOff + k], imag[aOff + k]);
      anchorPhase[k] = Math.atan2(imag[aOff + k], real[aOff + k]);
    }

    const mix = Math.max(0, Math.min(1, params.mix));
    const smear = Math.max(0, Math.min(1, params.phaseSmear));
    const shimmer = Math.max(0, Math.min(1, params.shimmer));
    const phaseState = new Float64Array(anchorPhase);
    // Nominal phase advance per hop preserves phase-vocoder coherence at zero smear
    const hopRatio = stft.hopSize / fftSize;

    for (let m = 0; m < numFrames; m++) {
      const cOff = m * fftSize;
      for (let k = 1; k < numBins - 1; k++) {
        const expectedAdvance = 2 * Math.PI * k * hopRatio;
        const drift = shimmer * (2 * Math.PI * (k / numBins)) * 0.17;
        const randStep = smear * (rng() * 2 - 1) * Math.PI * 0.65;
        if (m > 0) {
          phaseState[k] += expectedAdvance + drift + randStep;
        }

        const origR = real[cOff + k];
        const origI = imag[cOff + k];
        const frozenR = anchorMag[k] * Math.cos(phaseState[k]);
        const frozenI = anchorMag[k] * Math.sin(phaseState[k]);

        real[cOff + k] = (1 - mix) * origR + mix * frozenR;
        imag[cOff + k] = (1 - mix) * origI + mix * frozenI;
      }
      // Keep DC/Nyquist gently blended and strictly real
      real[cOff] = (1 - mix) * real[cOff] + mix * anchorMag[0];
      imag[cOff] = 0;
      const nyq = numBins - 1;
      real[cOff + nyq] = (1 - mix) * real[cOff + nyq] + mix * anchorMag[nyq];
      imag[cOff + nyq] = 0;
      enforceHermitianSymmetry(real, imag, cOff, fftSize);
    }
  }

  // Real 8-band log-spaced STFT Q-Mask painter
  if (params.qMaskEnabled && params.qMaskTable.length === 8) {
    const nyquist = sampleRate * 0.5;
    const minFreq = 40;
    const bandGains = new Float64Array(numBins);
    const logMin = Math.log(minFreq);
    const logRange = Math.log(Math.max(minFreq + 1, nyquist)) - logMin;

    for (let k = 0; k < numBins; k++) {
      const f = Math.max(minFreq, frequencies[k]);
      const norm = (Math.log(f) - logMin) / logRange;
      const idx = Math.max(0, Math.min(7, Math.floor(norm * 8)));
      bandGains[k] = Math.max(0, Math.min(1, params.qMaskTable[idx] ?? 1));
    }

    for (let m = 0; m < numFrames; m++) {
      const cOff = m * fftSize;
      for (let k = 0; k < numBins; k++) {
        const g = bandGains[k];
        real[cOff + k] *= g;
        imag[cOff + k] *= g;
      }
      enforceHermitianSymmetry(real, imag, cOff, fftSize);
    }
  }
}

/** Cubic Hermite fractional-sample interpolation with clamped boundary indexing. */
function cubicHermiteRead(signal: Float64Array, pos: number): number {
  const n = signal.length;
  if (n === 0) return 0;
  const i1 = Math.floor(pos);
  const t = pos - i1;
  const clamp = (idx: number) => (idx < 0 ? 0 : idx >= n ? n - 1 : idx);
  const y0 = signal[clamp(i1 - 1)];
  const y1 = signal[clamp(i1)];
  const y2 = signal[clamp(i1 + 1)];
  const y3 = signal[clamp(i1 + 2)];

  const c0 = y1;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * t + c2) * t + c1) * t + c0;
}

/**
 * Time-domain vinyl/tape degradation processor:
 *  - Capstan wow & flutter (Hermite fractional delay modulation)
 *  - Soft biased tanh saturation
 *  - Zero-order-hold sample-rate decimation
 *  - Uniform mid-tread bit-depth reduction with optional TPDF dither
 *  - Deterministic seeded vinyl crackle impulses + pink-filtered hiss
 */
export function applyTapeDegrade(
  input: Float64Array,
  sampleRate: number,
  params: TapeDegradeParams,
  channelSeedOffset = 0,
): Float64Array {
  const n = input.length;
  if (!params.enabled || n === 0) return new Float64Array(input);

  const output = new Float64Array(n);
  const rng = mulberry32(params.seed + channelSeedOffset * 7919);

  const wowSamples = Math.max(0, params.wowDepth) * 0.008 * sampleRate;
  const flutterSamples = Math.max(0, params.flutterDepth) * 0.0018 * sampleRate;
  const maxDelay = wowSamples + flutterSamples;
  const useModDelay = maxDelay > 0.01;

  const drive = 1 + Math.max(0, Math.min(1, params.saturation)) * 7.0;
  const tanhNorm = Math.tanh(drive);
  const bias = Math.max(0, Math.min(0.35, params.tapeBias));
  const biasOffset = Math.tanh(bias * drive);

  const decimate = Math.max(1, Math.min(32, Math.round(params.decimateFactor)));
  const bitDepth = Math.max(2, Math.min(24, Math.round(params.bitDepth)));
  const quantize = bitDepth < 24;
  const levels = Math.pow(2, bitDepth - 1);

  // Paul Kellet lightweight pink-noise filter state for warm tape hiss
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let crackleEnv = 0;
  let held = 0;

  const twoPi = 2 * Math.PI;
  const wowFreq = Math.max(0.05, params.wowRateHz);
  const flutterFreq = Math.max(1.0, params.flutterRateHz);
  const hissGain = Math.max(0, params.hiss) * 0.09;
  const crackleProb = Math.max(0, params.crackle) * 0.0022;

  for (let i = 0; i < n; i++) {
    let sample = input[i];

    // 1. Wow & Flutter fractional delay
    if (useModDelay) {
      const t = i / sampleRate;
      const delay =
        maxDelay * 0.5 +
        wowSamples * 0.5 * Math.sin(twoPi * wowFreq * t) +
        flutterSamples * 0.5 * Math.sin(twoPi * flutterFreq * t + 0.7);
      const readPos = i - delay;
      sample = readPos >= 0 ? cubicHermiteRead(input, readPos) : 0;
    }

    // 2. Soft biased tanh saturation
    if (params.saturation > 0.001 || bias > 0.001) {
      sample = (Math.tanh((sample + bias) * drive) - biasOffset) / tanhNorm;
    }

    // 3. Deterministic vinyl crackle & pink tape hiss
    if (hissGain > 0) {
      const white = rng() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      sample += (b0 + b1 + b2 + white * 0.14) * hissGain;
    }

    if (crackleProb > 0) {
      if (rng() < crackleProb) {
        const polarity = rng() > 0.5 ? 1 : -1;
        crackleEnv = polarity * (0.2 + 0.65 * Math.pow(rng(), 2.2)) * Math.max(0.25, params.crackle);
      }
      sample += crackleEnv;
      crackleEnv *= 0.84;
    }

    // 4. Sample-and-hold decimation + 5. Mid-tread quantization at held sample rate
    if (decimate > 1) {
      if (i % decimate === 0) {
        let s = sample;
        if (quantize) {
          const ditherVal = params.dither ? (rng() - rng()) / levels : 0;
          s = Math.max(-1, Math.min(1, Math.round((s + ditherVal) * levels) / levels));
        }
        held = s;
      }
      sample = held;
    } else if (quantize) {
      const ditherVal = params.dither ? (rng() - rng()) / levels : 0;
      sample = Math.max(-1, Math.min(1, Math.round((sample + ditherVal) * levels) / levels));
    }

    output[i] = sample;
  }

  return output;
}

function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return new Float32Array(channels[0]);
  const len = channels[0].length;
  const mono = new Float32Array(len);
  const scale = 1 / channels.length;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < len; i++) mono[i] += ch[i] * scale;
  }
  return mono;
}

function computeRms(buf: Float32Array | Float64Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return buf.length > 0 ? Math.sqrt(sum / buf.length) : 0;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Executes the complete non-destructive Archaeology DSP pipeline across all channels.
 * Produces wet output, exact dry-minus-wet residual ("removed artifact"), wet STFT,
 * and per-stage execution metrics.
 */
export function runArchaeologyPipeline(
  dryChannels: Float32Array[],
  sampleRate: number,
  params: ArchaeologyRackParams,
): PipelineOutput {
  const startAll = nowMs();
  const numChannels = Math.max(1, dryChannels.length);
  const length = dryChannels[0]?.length ?? 0;
  const stages: PipelineStageMetric[] = [];

  const anySpectralActive =
    params.gate.enabled ||
    params.fossil.enabled ||
    params.freeze.enabled ||
    params.freeze.qMaskEnabled;

  const wetWork: Float64Array[] = [];
  let noiseProfileBins: Float64Array | null = null;
  let tGate = 0;
  let tFossil = 0;
  let tFreeze = 0;
  let tTape = 0;

  for (let c = 0; c < numChannels; c++) {
    const src = dryChannels[c];
    let processed: Float64Array;
    let timePreprocessed: Float32Array | Float64Array = src;

    // Surgical zero-phase 50/60 Hz mains hum notch BEFORE STFT profiling so
    // the spectral noise-floor estimator doesn't even see the hum harmonics!
    if (params.fossil.enabled && params.fossil.humNotchMode !== 'off') {
      const sNotch = nowMs();
      const src64 = new Float64Array(src.length);
      for (let i = 0; i < src.length; i++) src64[i] = src[i];
      const humBase = params.fossil.humNotchMode === '50' ? 50 : 60;
      timePreprocessed = applyHumNotchZeroPhase(
        src64,
        sampleRate,
        humBase,
        params.fossil.humNotchHarmonics,
        params.fossil.humNotchDepthDb,
      );
      tFossil += nowMs() - sNotch;
    }

    if (anySpectralActive) {
      const stft = computeSTFT(timePreprocessed, {
        fftSize: params.fftSize,
        hopSize: params.hopSize,
        windowType: params.windowType,
        sampleRate,
        centered: true,
      });

      const s1 = nowMs();
      const gateRes = applySpectralGateSTFT(stft, params.gate);
      tGate += nowMs() - s1;
      if (c === 0) noiseProfileBins = gateRes.noiseProfile;

      const s2 = nowMs();
      applyFossilFilterSTFT(gateRes.real, gateRes.imag, stft, params.fossil);
      tFossil += nowMs() - s2;

      const s3 = nowMs();
      applyFreezeAndMaskSTFT(gateRes.real, gateRes.imag, stft, params.freeze);
      tFreeze += nowMs() - s3;

      processed = computeISTFT(
        {
          fftSize: stft.fftSize,
          hopSize: stft.hopSize,
          windowType: stft.windowType,
          originalLength: stft.originalLength,
          padSize: stft.padSize,
          numFrames: stft.numFrames,
          real: gateRes.real,
          imag: gateRes.imag,
        },
        length,
      );
    } else {
      processed = new Float64Array(timePreprocessed.length);
      for (let i = 0; i < timePreprocessed.length; i++) processed[i] = timePreprocessed[i];
    }

    const s4 = nowMs();
    if (params.tape.enabled) {
      processed = applyTapeDegrade(processed, sampleRate, params.tape, c);
    }
    tTape += nowMs() - s4;

    wetWork.push(processed);
  }

  stages.push(
    { id: 'gate', label: 'Spectral Gate', enabled: params.gate.enabled, durationMs: tGate },
    { id: 'fossil', label: 'Fossil / Hum Filter', enabled: params.fossil.enabled, durationMs: tFossil },
    {
      id: 'freeze',
      label: 'Freeze & Q-Mask',
      enabled: params.freeze.enabled || params.freeze.qMaskEnabled,
      durationMs: tFreeze,
    },
    { id: 'tape', label: 'Tape / Vinyl Degrade', enabled: params.tape.enabled, durationMs: tTape },
  );

  // Compute optional RMS loudness match for unbiased A/B comparison
  const dryMono = mixToMono(dryChannels);
  const dryRms = computeRms(dryMono);
  const rawWetMono = new Float64Array(length);
  for (let c = 0; c < numChannels; c++) {
    const inv = 1 / numChannels;
    for (let i = 0; i < length; i++) rawWetMono[i] += wetWork[c][i] * inv;
  }
  const wetRms = computeRms(rawWetMono);
  const rmsMatchGain =
    params.loudnessMatch && wetRms > 1e-6 && dryRms > 1e-6
      ? Math.max(0.15, Math.min(4.0, dryRms / wetRms))
      : 1.0;

  let peakWet = 0;
  let clippedSamples = 0;
  const wetChannels: Float32Array[] = [];
  const residualChannels: Float32Array[] = [];

  for (let c = 0; c < numChannels; c++) {
    const dry = dryChannels[c];
    const wet = new Float32Array(length);
    const res = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      let v = wetWork[c][i] * rmsMatchGain;
      if (params.softLimit && Math.abs(v) > 0.92) {
        const sign = v < 0 ? -1 : 1;
        const excess = Math.abs(v) - 0.92;
        v = sign * (0.92 + 0.079 * Math.tanh(excess / 0.079));
      }
      if (Math.abs(v) > peakWet) peakWet = Math.abs(v);
      if (Math.abs(v) >= 0.9999) clippedSamples++;
      wet[i] = v;
      res[i] = dry[i] - v;
    }
    wetChannels.push(wet);
    residualChannels.push(res);
  }

  const wetMono = mixToMono(wetChannels);
  const residualMono = mixToMono(residualChannels);
  const wetStft = computeSTFT(wetMono, {
    fftSize: params.fftSize,
    hopSize: params.hopSize,
    windowType: params.windowType,
    sampleRate,
    centered: true,
  });

  return {
    wetChannels,
    residualChannels,
    dryMono,
    wetMono,
    residualMono,
    wetStft,
    stages,
    peakWet,
    clippedSamples,
    rmsMatchGain,
    totalDurationMs: nowMs() - startAll,
    noiseProfileBins,
  };
}
