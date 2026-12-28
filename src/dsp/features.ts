/**
 * Scientifically rigorous time-domain & spectral feature extraction.
 *
 * Replaces all pseudoscientific stubs from v0 with real MIR / acoustic forensics
 * descriptors: RMS, peak, crest factor, DC offset, ZCR, spectral centroid,
 * spectral bandwidth, spectral rolloff (85%), Wiener entropy (spectral flatness),
 * normalized Shannon spectral entropy, parabolically interpolated dominant peak,
 * dual fundamental estimators (normalized autocorrelation + Harmonic Product Spectrum),
 * and spectral-flux onset transient density.
 */

import { computeSTFT, type STFTResult } from './stft.ts';

export interface FrameFeatures {
  times: Float32Array;
  centroidHz: Float32Array;
  rolloffHz: Float32Array;
  flatness: Float32Array;
  rms: Float32Array;
  spectralFlux: Float32Array;
  fundamentalHz: Float32Array;
}

export interface PitchEstimate {
  frequencyHz: number;
  confidence: number;
  method: 'autocorrelation' | 'hps' | 'none';
}

export interface AudioForensicFeatures {
  durationSec: number;
  sampleRate: number;
  numSamples: number;
  rms: number;
  rmsDb: number;
  peak: number;
  peakDb: number;
  crestFactor: number;
  crestFactorDb: number;
  dcOffset: number;
  zeroCrossingRate: number; // crossings per sample (0..1)
  zeroCrossingsPerSec: number;
  spectralCentroidHz: number;
  spectralBandwidthHz: number;
  spectralRolloffHz: number;
  rolloffPercent: number;
  spectralFlatness: number; // Wiener entropy [0, 1]
  spectralEntropy: number;  // Normalized Shannon entropy [0, 1]
  dominantPeakHz: number;
  fundamentalAutocorr: PitchEstimate;
  fundamentalHps: PitchEstimate;
  fundamentalHz: number;
  fundamentalConfidence: number;
  estimatedNoiseFloorDb: number;
  estimatedSnrDb: number;
  transientCount: number;
  transientDensity: number; // onsets / second
  frameFeatures: FrameFeatures;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function linearToDb(linear: number, floorDb = -120): number {
  if (!Number.isFinite(linear) || linear <= 0) return floorDb;
  return Math.max(floorDb, 20 * Math.log10(linear));
}

export function hzToNoteLabel(hz: number): string {
  if (!Number.isFinite(hz) || hz < 16 || hz > 20000) return '—';
  const midi = 69 + 12 * Math.log2(hz / 440);
  const rounded = Math.round(midi);
  const cents = Math.round((midi - rounded) * 100);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  const sign = cents >= 0 ? '+' : '';
  return `${name}${octave} ${sign}${cents}¢`;
}

/**
 * Computes spectral centroid from a one-sided magnitude spectrum.
 * Centroid = sum(f[k] * |X[k]|) / sum(|X[k]|)
 */
export function computeSpectralCentroid(
  magnitudes: Float32Array | Float64Array,
  sampleRate: number,
  fftSize: number,
): number {
  let num = 0;
  let den = 0;
  const binWidth = sampleRate / fftSize;
  for (let k = 0; k < magnitudes.length; k++) {
    const m = magnitudes[k];
    num += k * binWidth * m;
    den += m;
  }
  return den > 1e-18 ? num / den : 0;
}

/**
 * Computes spectral rolloff frequency where cumulative power reaches `percent` (default 0.85).
 */
export function computeSpectralRolloff(
  magnitudes: Float32Array | Float64Array,
  sampleRate: number,
  fftSize: number,
  percent = 0.85,
): number {
  const clamped = Math.max(0.01, Math.min(1.0, percent));
  let totalPower = 0;
  for (let k = 0; k < magnitudes.length; k++) {
    totalPower += magnitudes[k] * magnitudes[k];
  }
  if (totalPower <= 1e-24) return 0;

  const threshold = totalPower * clamped;
  let cumulative = 0;
  const binWidth = sampleRate / fftSize;
  for (let k = 0; k < magnitudes.length; k++) {
    cumulative += magnitudes[k] * magnitudes[k];
    if (cumulative >= threshold) {
      return k * binWidth;
    }
  }
  return (magnitudes.length - 1) * binWidth;
}

/**
 * Computes Wiener entropy / Spectral Flatness:
 * geometric_mean(P) / arithmetic_mean(P) in [0, 1].
 * Pure sine -> ~0.0, white noise -> ~1.0.
 */
export function computeSpectralFlatness(magnitudes: Float32Array | Float64Array): number {
  const n = magnitudes.length;
  if (n === 0) return 0;
  let logSum = 0;
  let arithSum = 0;
  const EPS = 1e-24;
  for (let k = 0; k < n; k++) {
    const p = magnitudes[k] * magnitudes[k] + EPS;
    logSum += Math.log(p);
    arithSum += p;
  }
  const arithMean = arithSum / n;
  if (arithMean <= EPS * 1.1) return 0;
  const geoMean = Math.exp(logSum / n);
  return Math.max(0, Math.min(1, geoMean / arithMean));
}

/**
 * Normalized Shannon spectral entropy in [0, 1] computed over power distribution.
 */
export function computeSpectralEntropy(magnitudes: Float32Array | Float64Array): number {
  const n = magnitudes.length;
  if (n <= 1) return 0;
  let totalPower = 0;
  for (let k = 0; k < n; k++) totalPower += magnitudes[k] * magnitudes[k];
  if (totalPower <= 1e-24) return 0;

  let entropy = 0;
  for (let k = 0; k < n; k++) {
    const p = (magnitudes[k] * magnitudes[k]) / totalPower;
    if (p > 1e-18) entropy -= p * Math.log(p);
  }
  return Math.max(0, Math.min(1, entropy / Math.log(n)));
}

/**
 * Finds the dominant peak frequency using parabolic interpolation in log-magnitude domain.
 */
export function computeDominantPeakHz(
  magnitudes: Float32Array | Float64Array,
  sampleRate: number,
  fftSize: number,
  minHz = 20,
): number {
  const binWidth = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(minHz / binWidth));
  const maxBin = magnitudes.length - 2;
  let bestBin = minBin;
  let bestVal = -1;
  for (let k = minBin; k <= maxBin; k++) {
    if (magnitudes[k] > bestVal) {
      bestVal = magnitudes[k];
      bestBin = k;
    }
  }
  if (bestVal <= 1e-12) return 0;

  const alpha = Math.log(Math.max(1e-18, magnitudes[bestBin - 1]));
  const beta = Math.log(Math.max(1e-18, magnitudes[bestBin]));
  const gamma = Math.log(Math.max(1e-18, magnitudes[bestBin + 1]));
  const denom = alpha - 2 * beta + gamma;
  const shift = Math.abs(denom) > 1e-12 ? 0.5 * ((alpha - gamma) / denom) : 0;
  const clampedShift = Math.max(-0.5, Math.min(0.5, shift));
  return (bestBin + clampedShift) * binWidth;
}

/**
 * Normalized autocorrelation pitch estimator over a bounded lag window.
 * Selects the strongest peak past the first negative zero-crossing to avoid
 * locking on lag 0 or trivial sub-harmonics.
 */
export function estimatePitchAutocorrelation(
  signal: Float32Array | Float64Array,
  sampleRate: number,
  minHz = 55,
  maxHz = 1200,
): PitchEstimate {
  const windowLen = Math.min(signal.length, Math.max(1024, Math.floor(sampleRate * 0.08)));
  if (windowLen < 64) {
    return { frequencyHz: 0, confidence: 0, method: 'autocorrelation' };
  }
  // Pick the highest-energy window so quiet intros don't fool pitch detection
  let bestStart = 0;
  let bestEnergy = -1;
  const stride = Math.max(128, Math.floor(windowLen / 2));
  for (let start = 0; start + windowLen <= signal.length; start += stride) {
    let e = 0;
    for (let i = 0; i < windowLen; i++) e += signal[start + i] * signal[start + i];
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = start;
    }
  }
  if (bestEnergy <= 1e-10) {
    return { frequencyHz: 0, confidence: 0, method: 'autocorrelation' };
  }

  let mean = 0;
  for (let i = 0; i < windowLen; i++) mean += signal[bestStart + i];
  mean /= windowLen;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(Math.floor(windowLen * 0.65), Math.ceil(sampleRate / minHz));
  if (maxLag <= minLag + 2) {
    return { frequencyHz: 0, confidence: 0, method: 'autocorrelation' };
  }

  const nacf = new Float64Array(maxLag + 2);
  let zeroLag = 0;
  for (let i = 0; i < windowLen; i++) {
    const v = signal[bestStart + i] - mean;
    zeroLag += v * v;
  }
  if (zeroLag <= 1e-12) {
    return { frequencyHz: 0, confidence: 0, method: 'autocorrelation' };
  }

  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let sum = 0;
    let e1 = 0;
    let e2 = 0;
    const limit = windowLen - lag;
    for (let i = 0; i < limit; i++) {
      const a = signal[bestStart + i] - mean;
      const b = signal[bestStart + i + lag] - mean;
      sum += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const denom = Math.sqrt(e1 * e2);
    nacf[lag] = denom > 1e-18 ? sum / denom : 0;
  }

  // First-peak heuristic (prefer true fundamental over half-frequency octave)
  let bestLag = -1;
  let globalMax = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (nacf[lag] > globalMax) {
      globalMax = nacf[lag];
      bestLag = lag;
    }
  }
  if (bestLag < 0 || globalMax < 0.25) {
    return { frequencyHz: 0, confidence: Math.max(0, globalMax), method: 'autocorrelation' };
  }

  const threshold = Math.max(0.55, globalMax * 0.9);
  let chosenLag = bestLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (nacf[lag] >= threshold && nacf[lag] >= nacf[lag - 1] && nacf[lag] >= nacf[lag + 1]) {
      chosenLag = lag;
      break;
    }
  }

  // Parabolic interpolation on lag peak
  const a = nacf[chosenLag - 1];
  const b = nacf[chosenLag];
  const c = nacf[chosenLag + 1];
  const denom = a - 2 * b + c;
  const shift = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  const refinedLag = chosenLag + shift;
  return {
    frequencyHz: refinedLag > 0 ? sampleRate / refinedLag : 0,
    confidence: Math.max(0, Math.min(1, b)),
    method: 'autocorrelation',
  };
}

/**
 * Harmonic Product Spectrum (HPS) estimator from a one-sided magnitude spectrum.
 * Multiplies downsampled copies of the spectrum (harmonics 1..H) so harmonics
 * reinforce at the fundamental bin.
 */
export function estimatePitchHPS(
  magnitudes: Float32Array | Float64Array,
  sampleRate: number,
  fftSize: number,
  harmonics = 4,
  minHz = 55,
  maxHz = 1200,
): PitchEstimate {
  const numBins = magnitudes.length;
  const binWidth = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(minHz / binWidth));
  const maxBin = Math.min(Math.floor(maxHz / binWidth), Math.floor((numBins - 1) / harmonics));
  if (maxBin <= minBin + 2) {
    return { frequencyHz: 0, confidence: 0, method: 'hps' };
  }

  // Work in log domain to prevent underflow and normalize dynamic range
  const logMag = new Float64Array(numBins);
  let maxMag = 0;
  for (let k = 0; k < numBins; k++) if (magnitudes[k] > maxMag) maxMag = magnitudes[k];
  if (maxMag <= 1e-12) return { frequencyHz: 0, confidence: 0, method: 'hps' };
  for (let k = 0; k < numBins; k++) {
    logMag[k] = Math.log(Math.max(1e-8, magnitudes[k] / maxMag));
  }

  const scoreAt = (bin: number): number => {
    let s = 0;
    for (let h = 1; h <= harmonics; h++) s += logMag[bin * h];
    return s;
  };

  let bestBin = minBin;
  let bestScore = -Infinity;
  let meanScore = 0;
  let count = 0;

  for (let k = minBin; k <= maxBin; k++) {
    const score = scoreAt(k);
    meanScore += score;
    count++;
    if (score > bestScore) {
      bestScore = score;
      bestBin = k;
    }
  }
  meanScore /= Math.max(1, count);

  const prevScore = bestBin > minBin ? scoreAt(bestBin - 1) : bestScore;
  const nextScore = bestBin < maxBin ? scoreAt(bestBin + 1) : bestScore;
  const denom = prevScore - 2 * bestScore + nextScore;
  const shift = Math.abs(denom) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (prevScore - nextScore)) / denom)) : 0;

  // Map excess score above background average into [0, 1] confidence
  const margin = Math.max(0, bestScore - meanScore);
  const confidence = Math.max(0, Math.min(1, margin / (harmonics * 3.5)));

  return {
    frequencyHz: (bestBin + shift) * binWidth,
    confidence,
    method: 'hps',
  };
}

/**
 * Full forensic feature extraction for a mono audio signal and its precomputed STFT.
 */
export function extractAudioFeatures(
  signal: Float32Array | Float64Array,
  sampleRate: number,
  existingStft?: STFTResult,
  rolloffPercent = 0.85,
): AudioForensicFeatures {
  const n = signal.length;
  const stft =
    existingStft ??
    computeSTFT(signal, {
      fftSize: 1024,
      hopSize: 256,
      windowType: 'hann',
      sampleRate,
    });

  // Time-domain descriptors
  let sum = 0;
  let sumSq = 0;
  let peak = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < n; i++) {
    const s = signal[i];
    sum += s;
    sumSq += s * s;
    const absS = Math.abs(s);
    if (absS > peak) peak = absS;
    if (i > 0) {
      const prev = signal[i - 1];
      if ((prev >= 0 && s < 0) || (prev < 0 && s >= 0)) zeroCrossings++;
    }
  }
  const dcOffset = n > 0 ? sum / n : 0;
  const rms = n > 0 ? Math.sqrt(sumSq / n) : 0;
  const crestFactor = rms > 1e-12 ? peak / rms : 0;
  const zeroCrossingRate = n > 1 ? zeroCrossings / (n - 1) : 0;
  const durationSec = sampleRate > 0 ? n / sampleRate : 0;

  // Frame-wise spectral descriptors + average magnitude spectrum
  const { numFrames, numBins, magnitudes, fftSize, times } = stft;
  const avgMag = new Float64Array(numBins);
  const frameCentroid = new Float32Array(numFrames);
  const frameRolloff = new Float32Array(numFrames);
  const frameFlatness = new Float32Array(numFrames);
  const frameRms = new Float32Array(numFrames);
  const frameFlux = new Float32Array(numFrames);
  const frameFundamental = new Float32Array(numFrames);

  const prevMag = new Float32Array(numBins);
  const sliceBuf = new Float32Array(numBins);

  for (let m = 0; m < numFrames; m++) {
    const offset = m * numBins;
    let flux = 0;
    let energySum = 0;
    for (let k = 0; k < numBins; k++) {
      const mag = magnitudes[offset + k];
      sliceBuf[k] = mag;
      avgMag[k] += mag;
      energySum += mag * mag;
      if (m > 0) {
        const diff = mag - prevMag[k];
        if (diff > 0) flux += diff;
      }
      prevMag[k] = mag;
    }

    frameCentroid[m] = computeSpectralCentroid(sliceBuf, sampleRate, fftSize);
    frameRolloff[m] = computeSpectralRolloff(sliceBuf, sampleRate, fftSize, rolloffPercent);
    frameFlatness[m] = computeSpectralFlatness(sliceBuf);
    frameRms[m] = Math.sqrt(energySum / numBins) * stft.magScale;
    frameFlux[m] = flux / numBins;
    const fHps = estimatePitchHPS(sliceBuf, sampleRate, fftSize, 3);
    frameFundamental[m] = fHps.confidence >= 0.4 ? fHps.frequencyHz : 0;
  }

  for (let k = 0; k < numBins; k++) {
    avgMag[k] /= Math.max(1, numFrames);
  }

  // Average spectral descriptors
  const spectralCentroidHz = computeSpectralCentroid(avgMag, sampleRate, fftSize);
  const spectralRolloffHz = computeSpectralRolloff(avgMag, sampleRate, fftSize, rolloffPercent);
  const spectralFlatness = computeSpectralFlatness(avgMag);
  const spectralEntropy = computeSpectralEntropy(avgMag);
  const dominantPeakHz = computeDominantPeakHz(avgMag, sampleRate, fftSize);

  // Spectral bandwidth (RMS spread around centroid)
  const binWidth = sampleRate / fftSize;
  let bwNum = 0;
  let bwDen = 0;
  for (let k = 0; k < numBins; k++) {
    const m = avgMag[k];
    const diff = k * binWidth - spectralCentroidHz;
    bwNum += diff * diff * m;
    bwDen += m;
  }
  const spectralBandwidthHz = bwDen > 1e-18 ? Math.sqrt(bwNum / bwDen) : 0;

  // Dual pitch estimators
  const fundamentalAutocorr = estimatePitchAutocorrelation(signal, sampleRate);
  const fundamentalHps = estimatePitchHPS(avgMag, sampleRate, fftSize, 4);
  const chosenPitch =
    fundamentalAutocorr.confidence >= 0.55 &&
    fundamentalAutocorr.confidence >= fundamentalHps.confidence - 0.1
      ? fundamentalAutocorr
      : fundamentalHps.confidence >= 0.35
        ? fundamentalHps
        : fundamentalAutocorr;

  // Noise floor & SNR proxy from frame RMS distribution (15th vs 90th percentile)
  const sortedFrameRms = Array.from(frameRms).sort((a, b) => a - b);
  const p15 = sortedFrameRms[Math.floor(0.15 * Math.max(0, sortedFrameRms.length - 1))] ?? 0;
  const p90 = sortedFrameRms[Math.floor(0.9 * Math.max(0, sortedFrameRms.length - 1))] ?? 0;
  const estimatedNoiseFloorDb = linearToDb(p15, -120);
  const estimatedSnrDb = Math.max(0, linearToDb(p90, -120) - estimatedNoiseFloorDb);

  // Spectral-flux adaptive onset detection (local peak exceeding mean + 1.5 * std)
  let fluxMean = 0;
  for (let m = 1; m < numFrames; m++) fluxMean += frameFlux[m];
  fluxMean /= Math.max(1, numFrames - 1);
  let fluxVar = 0;
  for (let m = 1; m < numFrames; m++) {
    const d = frameFlux[m] - fluxMean;
    fluxVar += d * d;
  }
  const fluxStd = Math.sqrt(fluxVar / Math.max(1, numFrames - 1));
  const onsetThresh = Math.max(fluxMean + 1.5 * fluxStd, 1e-3 * stft.maxMagnitude / numBins);
  const minGapFrames = Math.max(1, Math.floor((0.04 * sampleRate) / stft.hopSize));

  let transientCount = 0;
  let lastOnset = -minGapFrames;
  for (let m = 1; m < numFrames - 1; m++) {
    if (
      frameFlux[m] > onsetThresh &&
      frameFlux[m] >= frameFlux[m - 1] &&
      frameFlux[m] >= frameFlux[m + 1] &&
      m - lastOnset >= minGapFrames
    ) {
      transientCount++;
      lastOnset = m;
    }
  }
  const transientDensity = durationSec > 0 ? transientCount / durationSec : 0;

  return {
    durationSec,
    sampleRate,
    numSamples: n,
    rms,
    rmsDb: linearToDb(rms),
    peak,
    peakDb: linearToDb(peak),
    crestFactor,
    crestFactorDb: crestFactor > 0 ? 20 * Math.log10(crestFactor) : 0,
    dcOffset,
    zeroCrossingRate,
    zeroCrossingsPerSec: zeroCrossingRate * sampleRate,
    spectralCentroidHz,
    spectralBandwidthHz,
    spectralRolloffHz,
    rolloffPercent,
    spectralFlatness,
    spectralEntropy,
    dominantPeakHz,
    fundamentalAutocorr,
    fundamentalHps,
    fundamentalHz: chosenPitch.frequencyHz,
    fundamentalConfidence: chosenPitch.confidence,
    estimatedNoiseFloorDb,
    estimatedSnrDb,
    transientCount,
    transientDensity,
    frameFeatures: {
      times,
      centroidHz: frameCentroid,
      rolloffHz: frameRolloff,
      flatness: frameFlatness,
      rms: frameRms,
      spectralFlux: frameFlux,
      fundamentalHz: frameFundamental,
    },
  };
}
