/**
 * Pure radix-2 Cooley-Tukey FFT / IFFT engine with cached twiddle factors
 * and bit-reversal tables for fast repeated STFT evaluation.
 *
 * Uses Float64 precision internally so round-trip error stays below 1e-12
 * and Parseval's theorem holds to machine precision.
 */

export interface ComplexSpectrum {
  real: Float64Array;
  imag: Float64Array;
}

interface FFTPlan {
  size: number;
  bitRev: Uint32Array;
  cosTable: Float64Array;
  sinTable: Float64Array;
}

const MAX_FFT_SIZE = 1 << 20; // 1,048,576 safety ceiling
const planCache = new Map<number, FFTPlan>();

export function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

export function nextPowerOfTwo(n: number): number {
  if (!Number.isFinite(n) || n <= 2) return 2;
  const target = Math.ceil(n);
  if (target > MAX_FFT_SIZE) {
    throw new RangeError(`Requested FFT size ${target} exceeds maximum ${MAX_FFT_SIZE}`);
  }
  let p = 2;
  while (p < target) p <<= 1;
  return p;
}

function getPlan(size: number): FFTPlan {
  if (!isPowerOfTwo(size)) {
    throw new RangeError(`FFT size must be a power of two >= 2, got ${size}`);
  }
  if (size > MAX_FFT_SIZE) {
    throw new RangeError(`FFT size ${size} exceeds maximum ${MAX_FFT_SIZE}`);
  }
  const existing = planCache.get(size);
  if (existing) return existing;

  const bits = Math.round(Math.log2(size));
  const bitRev = new Uint32Array(size);
  for (let i = 0; i < size; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }

  const half = size >> 1;
  const cosTable = new Float64Array(half);
  const sinTable = new Float64Array(half);
  const factor = (-2 * Math.PI) / size;
  for (let k = 0; k < half; k++) {
    cosTable[k] = Math.cos(factor * k);
    sinTable[k] = Math.sin(factor * k);
  }

  const plan: FFTPlan = { size, bitRev, cosTable, sinTable };
  // Bounded cache to avoid unbounded memory growth
  if (planCache.size >= 16) {
    const oldestKey = planCache.keys().next().value;
    if (oldestKey !== undefined) planCache.delete(oldestKey);
  }
  planCache.set(size, plan);
  return plan;
}

/**
 * In-place iterative radix-2 Cooley-Tukey FFT.
 * When `inverse` is true, computes the unshifted inverse DFT divided by N.
 */
export function fftInPlace(real: Float64Array, imag: Float64Array, inverse = false): void {
  const n = real.length;
  if (imag.length !== n) {
    throw new RangeError(`Real (${n}) and imaginary (${imag.length}) lengths must match`);
  }
  const plan = getPlan(n);
  const { bitRev, cosTable, sinTable } = plan;

  // Bit-reversal permutation
  for (let i = 0; i < n; i++) {
    const j = bitRev[i];
    if (j > i) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  const sinSign = inverse ? -1 : 1;

  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      let tableIdx = 0;
      for (let j = 0; j < half; j++) {
        const wr = cosTable[tableIdx];
        const wi = sinSign * sinTable[tableIdx];
        const uIdx = i + j;
        const vIdx = uIdx + half;
        const ur = real[uIdx];
        const ui = imag[uIdx];
        const vr = real[vIdx];
        const vi = imag[vIdx];
        const tr = wr * vr - wi * vi;
        const ti = wr * vi + wi * vr;
        real[uIdx] = ur + tr;
        imag[uIdx] = ui + ti;
        real[vIdx] = ur - tr;
        imag[vIdx] = ui - ti;
        tableIdx += step;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

export function forwardFFT(signal: Float32Array | Float64Array, fftSize?: number): ComplexSpectrum {
  const n = fftSize ?? (isPowerOfTwo(signal.length) ? signal.length : nextPowerOfTwo(signal.length));
  if (!isPowerOfTwo(n)) {
    throw new RangeError(`FFT size must be a power of two, got ${n}`);
  }
  const real = new Float64Array(n);
  const imag = new Float64Array(n);
  const copyLen = Math.min(signal.length, n);
  for (let i = 0; i < copyLen; i++) {
    real[i] = signal[i];
  }
  fftInPlace(real, imag, false);
  return { real, imag };
}

export function inverseFFT(realInput: Float64Array, imagInput: Float64Array): Float64Array {
  const real = new Float64Array(realInput);
  const imag = new Float64Array(imagInput);
  fftInPlace(real, imag, true);
  return real;
}

/**
 * One-sided magnitude spectrum (bins 0..N/2).
 */
export function magnitudeSpectrum(real: Float64Array, imag: Float64Array): Float64Array {
  const numBins = (real.length >> 1) + 1;
  const mag = new Float64Array(numBins);
  for (let k = 0; k < numBins; k++) {
    mag[k] = Math.hypot(real[k], imag[k]);
  }
  return mag;
}

/**
 * One-sided power spectrum (|X[k]|^2, bins 0..N/2).
 */
export function powerSpectrum(real: Float64Array, imag: Float64Array): Float64Array {
  const numBins = (real.length >> 1) + 1;
  const pow = new Float64Array(numBins);
  for (let k = 0; k < numBins; k++) {
    const r = real[k];
    const im = imag[k];
    pow[k] = r * r + im * im;
  }
  return pow;
}

/**
 * Time-domain signal energy sum(x[n]^2).
 */
export function totalTimeEnergy(signal: Float32Array | Float64Array): number {
  let sum = 0;
  for (let i = 0; i < signal.length; i++) {
    sum += signal[i] * signal[i];
  }
  return sum;
}

/**
 * Frequency-domain energy (1/N) * sum(|X[k]|^2), which equals totalTimeEnergy
 * by Parseval's theorem.
 */
export function totalFreqEnergy(real: Float64Array, imag: Float64Array): number {
  const n = real.length;
  let sum = 0;
  for (let k = 0; k < n; k++) {
    sum += real[k] * real[k] + imag[k] * imag[k];
  }
  return sum / n;
}
