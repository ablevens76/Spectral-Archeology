/**
 * Window functions and Constant Overlap-Add (COLA) verification.
 *
 * Uses DFT-even (periodic) windows by default so Hann satisfies exact COLA
 * at 50% (hop = N/2) and 75% (hop = N/4) overlap, and Hamming satisfies exact
 * COLA at 50% and 75% overlap.
 */

export type WindowType = 'hann' | 'hamming' | 'blackman' | 'rectangular';

export interface ColaReport {
  windowType: WindowType;
  size: number;
  hopSize: number;
  minSum: number;
  maxSum: number;
  meanSum: number;
  maxDeviation: number;
  isCola: boolean;
}

const windowCache = new Map<string, Float64Array>();

export function createWindow(type: WindowType, size: number, periodic = true): Float64Array {
  if (!Number.isInteger(size) || size < 2) {
    throw new RangeError(`Window size must be an integer >= 2, got ${size}`);
  }
  const cacheKey = `${type}:${size}:${periodic ? 1 : 0}`;
  const cached = windowCache.get(cacheKey);
  if (cached) return cached;

  const win = new Float64Array(size);
  const denom = periodic ? size : size - 1;
  const twoPi = 2 * Math.PI;

  for (let n = 0; n < size; n++) {
    const phase = (twoPi * n) / denom;
    switch (type) {
      case 'rectangular':
        win[n] = 1.0;
        break;
      case 'hann':
        win[n] = 0.5 * (1 - Math.cos(phase));
        break;
      case 'hamming':
        win[n] = 0.54 - 0.46 * Math.cos(phase);
        break;
      case 'blackman':
        // Standard exact-ish 3-term Blackman coefficients
        win[n] = 0.42 - 0.5 * Math.cos(phase) + 0.08 * Math.cos(2 * phase);
        break;
    }
  }

  if (windowCache.size >= 32) {
    const oldest = windowCache.keys().next().value;
    if (oldest !== undefined) windowCache.delete(oldest);
  }
  windowCache.set(cacheKey, win);
  return win;
}

export function coherentGain(win: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < win.length; i++) sum += win[i];
  return sum / win.length;
}

export function windowEnergy(win: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < win.length; i++) sum += win[i] * win[i];
  return sum;
}

/**
 * Equivalent Noise Bandwidth (ENBW) in bins.
 * Rectangular = 1.0, Hann ~= 1.5, Hamming ~= 1.36, Blackman ~= 1.73.
 */
export function equivalentNoiseBandwidth(win: Float64Array): number {
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < win.length; i++) {
    sum += win[i];
    sumSq += win[i] * win[i];
  }
  if (sum === 0) return 0;
  return (win.length * sumSq) / (sum * sum);
}

/**
 * Numerically verifies the Constant Overlap-Add (COLA) sum across an interior
 * steady-state region of overlapping shifted windows.
 */
export function verifyCola(
  windowType: WindowType,
  size: number,
  hopSize: number,
  squared = false,
  tolerance = 1e-6,
): ColaReport {
  if (!Number.isInteger(hopSize) || hopSize < 1 || hopSize > size) {
    throw new RangeError(`hopSize must satisfy 1 <= hopSize <= ${size}, got ${hopSize}`);
  }
  const win = createWindow(windowType, size, true);
  const numFrames = Math.ceil(size / hopSize) * 4;
  const totalLen = (numFrames - 1) * hopSize + size;
  const acc = new Float64Array(totalLen);

  for (let m = 0; m < numFrames; m++) {
    const start = m * hopSize;
    for (let n = 0; n < size; n++) {
      const val = squared ? win[n] * win[n] : win[n];
      acc[start + n] += val;
    }
  }

  const checkStart = size;
  const checkEnd = totalLen - size;
  let minSum = Infinity;
  let maxSum = -Infinity;
  let sumAll = 0;
  const count = checkEnd - checkStart;
  for (let i = checkStart; i < checkEnd; i++) {
    const v = acc[i];
    if (v < minSum) minSum = v;
    if (v > maxSum) maxSum = v;
    sumAll += v;
  }
  const meanSum = count > 0 ? sumAll / count : 0;
  const maxDeviation = Math.max(Math.abs(maxSum - meanSum), Math.abs(minSum - meanSum));
  return {
    windowType,
    size,
    hopSize,
    minSum,
    maxSum,
    meanSum,
    maxDeviation,
    isCola: maxDeviation <= tolerance,
  };
}
