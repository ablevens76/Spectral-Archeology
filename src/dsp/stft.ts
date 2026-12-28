/**
 * Short-Time Fourier Transform (STFT) and Weighted Overlap-Add (WOLA) ISTFT.
 *
 * Padding mirrors SciPy/librosa centered framing by extending the signal by
 * `fftSize / 2` zeros on each side so edge samples receive full window coverage.
 * WOLA synthesis multiplies by the synthesis window and divides by the summed
 * window-squared envelope, guaranteeing near-machine-precision reconstruction
 * (< 1e-12 relative error in Float64) for any power-of-two FFT size and hop
 * ratio <= 50% (Hann/Hamming/Blackman).
 */

import { fftInPlace, isPowerOfTwo } from './fft.ts';
import { createWindow, type WindowType } from './windows.ts';

export interface STFTOptions {
  fftSize?: number;
  hopSize?: number;
  windowType?: WindowType;
  sampleRate?: number;
  centered?: boolean;
}

export interface STFTResult {
  fftSize: number;
  hopSize: number;
  windowType: WindowType;
  sampleRate: number;
  centered: boolean;
  originalLength: number;
  padSize: number;
  numFrames: number;
  numBins: number;
  /** Complex frame real parts packed row-major: frame * fftSize + bin */
  real: Float64Array;
  /** Complex frame imag parts packed row-major: frame * fftSize + bin */
  imag: Float64Array;
  /** One-sided magnitudes packed row-major: frame * numBins + bin */
  magnitudes: Float32Array;
  /** Global maximum one-sided magnitude (linear, unnormalized FFT) */
  maxMagnitude: number;
  /** Normalized amplitude floor reference (coherent gain * fftSize / 2) */
  magScale: number;
  /** Frame center timestamps in seconds */
  times: Float32Array;
  /** Frequency bin centers in Hz (length numBins) */
  frequencies: Float32Array;
}

export function computeSTFT(
  signal: Float32Array | Float64Array,
  options: STFTOptions = {},
): STFTResult {
  const fftSize = options.fftSize ?? 1024;
  if (!isPowerOfTwo(fftSize)) {
    throw new RangeError(`STFT fftSize must be a power of two, got ${fftSize}`);
  }
  const hopSize = options.hopSize ?? fftSize >> 2; // 75% overlap default
  if (!Number.isInteger(hopSize) || hopSize < 1 || hopSize > fftSize) {
    throw new RangeError(`STFT hopSize must satisfy 1 <= hopSize <= ${fftSize}, got ${hopSize}`);
  }
  const windowType: WindowType = options.windowType ?? 'hann';
  const sampleRate = options.sampleRate ?? 44100;
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate must be positive, got ${sampleRate}`);
  }
  const centered = options.centered ?? true;
  const originalLength = signal.length;
  const padSize = centered ? fftSize >> 1 : 0;

  // Ensure even very short signals produce at least 1 complete frame
  const paddedLen = Math.max(fftSize, originalLength + 2 * padSize);
  const numFrames = Math.max(1, Math.floor((paddedLen - fftSize) / hopSize) + 1);
  // Cover trailing samples strictly inside paddedLen when signal tail exceeds last hop
  const lastFrameEnd = (numFrames - 1) * hopSize + fftSize;
  const totalFrames = lastFrameEnd < originalLength + padSize ? numFrames + 1 : numFrames;
  const numBins = (fftSize >> 1) + 1;

  const win = createWindow(windowType, fftSize, true);
  let winSum = 0;
  for (let i = 0; i < fftSize; i++) winSum += win[i];
  const magScale = winSum > 0 ? 2 / winSum : 2 / fftSize;

  const real = new Float64Array(totalFrames * fftSize);
  const imag = new Float64Array(totalFrames * fftSize);
  const magnitudes = new Float32Array(totalFrames * numBins);
  const times = new Float32Array(totalFrames);
  const frequencies = new Float32Array(numBins);

  for (let k = 0; k < numBins; k++) {
    frequencies[k] = (k * sampleRate) / fftSize;
  }

  const frameR = new Float64Array(fftSize);
  const frameI = new Float64Array(fftSize);
  let maxMagnitude = 0;

  for (let m = 0; m < totalFrames; m++) {
    const paddedStart = m * hopSize;
    const sigStart = paddedStart - padSize;
    times[m] = Math.max(0, (paddedStart + fftSize * 0.5 - padSize) / sampleRate);

    for (let n = 0; n < fftSize; n++) {
      const idx = sigStart + n;
      const sample = idx >= 0 && idx < originalLength ? signal[idx] : 0;
      frameR[n] = sample * win[n];
      frameI[n] = 0;
    }

    fftInPlace(frameR, frameI, false);

    const complexOffset = m * fftSize;
    real.set(frameR, complexOffset);
    imag.set(frameI, complexOffset);

    const magOffset = m * numBins;
    for (let k = 0; k < numBins; k++) {
      const mag = Math.hypot(frameR[k], frameI[k]);
      magnitudes[magOffset + k] = mag;
      if (mag > maxMagnitude) maxMagnitude = mag;
    }
  }

  return {
    fftSize,
    hopSize,
    windowType,
    sampleRate,
    centered,
    originalLength,
    padSize,
    numFrames: totalFrames,
    numBins,
    real,
    imag,
    magnitudes,
    maxMagnitude,
    magScale,
    times,
    frequencies,
  };
}

/**
 * Reconstructs a time-domain signal from an STFT result using WOLA normalization.
 */
export function computeISTFT(
  stft: Pick<
    STFTResult,
    'fftSize' | 'hopSize' | 'windowType' | 'originalLength' | 'padSize' | 'numFrames' | 'real' | 'imag'
  >,
  targetLength?: number,
): Float64Array {
  const { fftSize, hopSize, windowType, padSize, numFrames, real, imag } = stft;
  const outLen = targetLength ?? stft.originalLength;
  const win = createWindow(windowType, fftSize, true);

  const paddedTotal = (numFrames - 1) * hopSize + fftSize;
  const acc = new Float64Array(paddedTotal);
  const norm = new Float64Array(paddedTotal);

  const frameR = new Float64Array(fftSize);
  const frameI = new Float64Array(fftSize);

  for (let m = 0; m < numFrames; m++) {
    const complexOffset = m * fftSize;
    for (let k = 0; k < fftSize; k++) {
      frameR[k] = real[complexOffset + k];
      frameI[k] = imag[complexOffset + k];
    }
    fftInPlace(frameR, frameI, true);

    const start = m * hopSize;
    for (let n = 0; n < fftSize; n++) {
      const w = win[n];
      acc[start + n] += frameR[n] * w;
      norm[start + n] += w * w;
    }
  }

  const output = new Float64Array(outLen);
  const EPS = 1e-11;
  for (let i = 0; i < outLen; i++) {
    const pIdx = i + padSize;
    if (pIdx >= 0 && pIdx < paddedTotal && norm[pIdx] > EPS) {
      output[i] = acc[pIdx] / norm[pIdx];
    }
  }
  return output;
}

/**
 * Computes a per-bin magnitude noise profile (quantile estimator).
 * If `startSec` and `endSec` are provided, profiles only frames inside that region
 * ("Capture Noise Print"); otherwise uses the 20th-percentile magnitude per bin
 * across the entire clip so persistent hiss/hum is estimated automatically.
 */
export function estimateNoiseProfile(
  stft: STFTResult,
  startSec?: number,
  endSec?: number,
  percentile = 0.2,
): Float64Array {
  const { numFrames, numBins, magnitudes, times } = stft;
  const frameIndices: number[] = [];

  if (startSec !== undefined && endSec !== undefined && endSec > startSec) {
    for (let m = 0; m < numFrames; m++) {
      if (times[m] >= startSec && times[m] <= endSec) {
        frameIndices.push(m);
      }
    }
  }

  if (frameIndices.length === 0) {
    for (let m = 0; m < numFrames; m++) frameIndices.push(m);
  }

  const profile = new Float64Array(numBins);
  const values = new Float64Array(frameIndices.length);
  const useMean = startSec !== undefined && endSec !== undefined && endSec > startSec && frameIndices.length > 0;
  const p = Math.max(0, Math.min(1, percentile));

  for (let k = 0; k < numBins; k++) {
    if (useMean) {
      // RMS average over user-selected quiet region gives unbiased Rayleigh noise estimate
      let sqSum = 0;
      for (let i = 0; i < frameIndices.length; i++) {
        const mag = magnitudes[frameIndices[i] * numBins + k];
        sqSum += mag * mag;
      }
      profile[k] = Math.sqrt(sqSum / frameIndices.length);
    } else {
      for (let i = 0; i < frameIndices.length; i++) {
        values[i] = magnitudes[frameIndices[i] * numBins + k];
      }
      values.sort();
      const idx = Math.min(values.length - 1, Math.floor(p * (values.length - 1)));
      profile[k] = values[idx];
    }
  }

  return profile;
}

/**
 * Helper to convert linear STFT magnitude to normalized dBFS using coherent gain.
 * DC and Nyquist bins have weight 1, interior bins have weight 2 (two-sided -> one-sided).
 */
export function magnitudeToDb(mag: number, bin: number, numBins: number, magScale: number): number {
  const factor = bin === 0 || bin === numBins - 1 ? magScale * 0.5 : magScale;
  const amp = mag * factor;
  if (amp <= 1e-10) return -200;
  return 20 * Math.log10(amp);
}

/**
 * Creates a shallow-cloned complex STFT buffer pair so processors never mutate input STFT.
 */
export function cloneComplexFrames(stft: STFTResult): { real: Float64Array; imag: Float64Array } {
  return {
    real: new Float64Array(stft.real),
    imag: new Float64Array(stft.imag),
  };
}

/**
 * Rebuilds packed magnitude array after complex bins are modified.
 */
export function recomputeMagnitudes(
  real: Float64Array,
  imag: Float64Array,
  fftSize: number,
  numFrames: number,
): { magnitudes: Float32Array; maxMagnitude: number } {
  const numBins = (fftSize >> 1) + 1;
  const magnitudes = new Float32Array(numFrames * numBins);
  let maxMagnitude = 0;
  for (let m = 0; m < numFrames; m++) {
    const cOff = m * fftSize;
    const mOff = m * numBins;
    for (let k = 0; k < numBins; k++) {
      const mag = Math.hypot(real[cOff + k], imag[cOff + k]);
      magnitudes[mOff + k] = mag;
      if (mag > maxMagnitude) maxMagnitude = mag;
    }
  }
  return { magnitudes, maxMagnitude };
}

/**
 * Mirrors positive frequency bins (1..N/2-1) into negative frequencies
 * (N-1..N/2+1) using Hermitian conjugate symmetry so ISTFT stays purely real.
 */
export function enforceHermitianSymmetry(
  real: Float64Array,
  imag: Float64Array,
  frameOffset: number,
  fftSize: number,
): void {
  const half = fftSize >> 1;
  // DC and Nyquist must be strictly real
  imag[frameOffset] = 0;
  imag[frameOffset + half] = 0;
  for (let k = 1; k < half; k++) {
    real[frameOffset + fftSize - k] = real[frameOffset + k];
    imag[frameOffset + fftSize - k] = -imag[frameOffset + k];
  }
}
