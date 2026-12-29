import assert from 'node:assert/strict';
import test from 'node:test';

import {
  forwardFFT,
  inverseFFT,
  isPowerOfTwo,
  magnitudeSpectrum,
  nextPowerOfTwo,
  totalFreqEnergy,
  totalTimeEnergy,
} from '../src/dsp/fft.ts';
import {
  computeDominantPeakHz,
  computeSpectralCentroid,
  computeSpectralEntropy,
  computeSpectralFlatness,
  computeSpectralRolloff,
  estimatePitchAutocorrelation,
  estimatePitchHPS,
  extractAudioFeatures,
  hzToNoteLabel,
} from '../src/dsp/features.ts';
import {
  applyTapeDegrade,
  computeGateGain,
  createNeutralParams,
  mulberry32,
  runArchaeologyPipeline,
} from '../src/dsp/processors.ts';
import { generateForensicReport, generateSpectrogramSvg } from '../src/dsp/report.ts';
import { generateSpecimen, SPECIMEN_CATALOG } from '../src/dsp/specimens.ts';
import { computeISTFT, computeSTFT } from '../src/dsp/stft.ts';
import { decodeWavPcm, encodeWav, parseWavHeader } from '../src/dsp/wav.ts';
import { createWindow, equivalentNoiseBandwidth, verifyCola } from '../src/dsp/windows.ts';

function maxAbsError(a: ArrayLike<number>, b: ArrayLike<number>): number {
  assert.equal(a.length, b.length, 'buffer lengths must match');
  let maxErr = 0;
  for (let i = 0; i < a.length; i++) {
    const err = Math.abs(a[i] - b[i]);
    if (err > maxErr) maxErr = err;
  }
  return maxErr;
}

test('FFT utility guards power-of-two sizing', () => {
  assert.equal(isPowerOfTwo(2), true);
  assert.equal(isPowerOfTwo(1024), true);
  assert.equal(isPowerOfTwo(1000), false);
  assert.equal(isPowerOfTwo(1), false);
  assert.equal(nextPowerOfTwo(513), 1024);
  assert.throws(() => forwardFFT(new Float64Array(8), 10), RangeError);
});

test('FFT -> IFFT round-trip error is < 1e-10 and satisfies Parseval theorem', () => {
  const n = 1024;
  const rng = mulberry32(1337);
  const signal = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    signal[i] =
      0.55 * Math.sin((2 * Math.PI * 17 * i) / n) +
      0.25 * Math.cos((2 * Math.PI * 93 * i) / n) +
      0.15 * (rng() * 2 - 1);
  }

  const { real, imag } = forwardFFT(signal);
  const recovered = inverseFFT(real, imag);
  const err = maxAbsError(signal, recovered);
  assert.ok(err < 1e-10, `Expected round-trip error < 1e-10, got ${err}`);

  const eTime = totalTimeEnergy(signal);
  const eFreq = totalFreqEnergy(real, imag);
  const relParsevalErr = Math.abs(eTime - eFreq) / eTime;
  assert.ok(relParsevalErr < 1e-12, `Parseval relative error ${relParsevalErr} exceeded 1e-12`);
});

test('Periodic COLA window identities hold exactly', () => {
  // Hann at 50% and 75% overlap (linear and squared WOLA)
  assert.equal(verifyCola('hann', 1024, 512, false).isCola, true);
  assert.equal(verifyCola('hann', 1024, 256, false).isCola, true);
  assert.equal(verifyCola('hann', 1024, 256, true).isCola, true);

  // Hamming at 50% and 75% overlap
  assert.equal(verifyCola('hamming', 1024, 512, false).isCola, true);
  assert.equal(verifyCola('hamming', 1024, 256, false).isCola, true);

  // Blackman at 75% overlap
  assert.equal(verifyCola('blackman', 1024, 256, false, 1e-4).isCola, true);

  // ENBW sanity checks
  assert.ok(Math.abs(equivalentNoiseBandwidth(createWindow('rectangular', 512)) - 1.0) < 1e-6);
  assert.ok(Math.abs(equivalentNoiseBandwidth(createWindow('hann', 512)) - 1.5) < 1e-3);
  assert.ok(Math.abs(equivalentNoiseBandwidth(createWindow('hamming', 512)) - 1.3628) < 1e-2);
});

test('STFT -> WOLA ISTFT round-trip error is < 1e-10 across entire signal including edges', () => {
  const sr = 22050;
  const len = 8192;
  const signal = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    signal[i] =
      0.5 * Math.sin(2 * Math.PI * 440 * t) +
      0.3 * Math.sin(2 * Math.PI * 1230.5 * t) +
      0.15 * Math.cos(2 * Math.PI * 3310 * t);
  }

  for (const windowType of ['hann', 'hamming', 'blackman'] as const) {
    const stft = computeSTFT(signal, { fftSize: 1024, hopSize: 256, windowType, sampleRate: sr });
    const recon = computeISTFT(stft, len);
    const err = maxAbsError(signal, recon);
    assert.ok(err < 1e-10, `STFT/ISTFT (${windowType}) error ${err} exceeded 1e-10`);
  }
});

test('Spectral centroid, rolloff, flatness (Wiener entropy), and entropy match theory', () => {
  const sr = 16384;
  const n = 2048;

  // Pure tone at bin k=64 -> 512 Hz
  const tone = new Float64Array(n);
  for (let i = 0; i < n; i++) tone[i] = Math.sin((2 * Math.PI * 64 * i) / n);
  const toneSpec = forwardFFT(tone);
  const toneMag = magnitudeSpectrum(toneSpec.real, toneSpec.imag);

  const toneCentroid = computeSpectralCentroid(toneMag, sr, n);
  assert.ok(Math.abs(toneCentroid - 512) < 1.0, `Expected centroid ~512 Hz, got ${toneCentroid}`);

  const toneRolloff = computeSpectralRolloff(toneMag, sr, n, 0.85);
  assert.ok(Math.abs(toneRolloff - 512) < 16, `Expected rolloff ~512 Hz, got ${toneRolloff}`);

  const toneFlatness = computeSpectralFlatness(toneMag);
  assert.ok(toneFlatness < 1e-4, `Pure tone flatness should be ~0, got ${toneFlatness}`);

  const toneEntropy = computeSpectralEntropy(toneMag);
  assert.ok(toneEntropy < 0.05, `Pure tone entropy should be ~0, got ${toneEntropy}`);

  // Broadband uniform-like spectrum -> high flatness & entropy
  const flatMag = new Float64Array(n / 2 + 1).fill(1.0);
  assert.ok(Math.abs(computeSpectralFlatness(flatMag) - 1.0) < 1e-10);
  assert.ok(Math.abs(computeSpectralEntropy(flatMag) - 1.0) < 1e-10);
  const flatRolloff = computeSpectralRolloff(flatMag, sr, n, 0.85);
  const expectedRolloff = 0.85 * (sr / 2);
  assert.ok(
    Math.abs(flatRolloff - expectedRolloff) < sr / n * 2,
    `Expected flat rolloff ~${expectedRolloff}, got ${flatRolloff}`,
  );
  const flatCentroid = computeSpectralCentroid(flatMag, sr, n);
  assert.ok(Math.abs(flatCentroid - sr / 4) < 10, `Expected flat centroid ~${sr / 4}, got ${flatCentroid}`);

  // Parabolic peak interpolation catches off-bin tone accurately
  const offBinFreq = 442.7;
  const win = createWindow('hann', n, true);
  const offTone = new Float64Array(n);
  for (let i = 0; i < n; i++) offTone[i] = Math.sin((2 * Math.PI * offBinFreq * i) / sr) * win[i];
  const offSpec = forwardFFT(offTone);
  const peakHz = computeDominantPeakHz(magnitudeSpectrum(offSpec.real, offSpec.imag), sr, n);
  assert.ok(Math.abs(peakHz - offBinFreq) < 1.5, `Expected peak ~${offBinFreq} Hz, got ${peakHz}`);
});

test('Dual fundamental pitch estimators track rich harmonic signal', () => {
  const sr = 22050;
  const f0 = 196.0; // G3
  const len = 8192;
  const sig = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    sig[i] =
      0.5 * Math.sin(2 * Math.PI * f0 * t) +
      0.35 * Math.sin(2 * Math.PI * 2 * f0 * t) +
      0.22 * Math.sin(2 * Math.PI * 3 * f0 * t) +
      0.12 * Math.sin(2 * Math.PI * 4 * f0 * t);
  }

  const ac = estimatePitchAutocorrelation(sig, sr);
  assert.ok(Math.abs(ac.frequencyHz - f0) < 2.0, `Autocorr expected ${f0}, got ${ac.frequencyHz}`);
  assert.ok(ac.confidence > 0.9, `Expected high confidence, got ${ac.confidence}`);

  const stft = computeSTFT(sig, { fftSize: 2048, hopSize: 512, sampleRate: sr });
  const avg = new Float64Array(stft.numBins);
  for (let m = 0; m < stft.numFrames; m++) {
    for (let k = 0; k < stft.numBins; k++) avg[k] += stft.magnitudes[m * stft.numBins + k];
  }
  const hps = estimatePitchHPS(avg, sr, 2048, 4);
  assert.ok(Math.abs(hps.frequencyHz - f0) < 4.0, `HPS expected ${f0}, got ${hps.frequencyHz}`);
  assert.match(hzToNoteLabel(440), /^A4 \+0¢$/);
});

test('Spectral gate attenuates noise-only floor while preserving strong harmonic tone', () => {
  // Unit curve verification
  assert.equal(computeGateGain(100, 1, 10, 30, 6), 1.0);
  const atten = computeGateGain(0.5, 1, 10, 30, 6);
  const expectedMin = Math.pow(10, -30 / 20);
  assert.ok(Math.abs(atten - expectedMin) < 1e-6);

  // Full pipeline attenuation test on noisy tone
  const sr = 22050;
  const len = 22050; // 1.0 sec
  const rng = mulberry32(999);
  const noisy = new Float32Array(len);
  const pureTone = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const tone = i >= sr * 0.45 && i <= sr * 0.85 ? 0.65 * Math.sin((2 * Math.PI * 1000 * i) / sr) : 0;
    const noise = (rng() * 2 - 1) * 0.04;
    pureTone[i] = tone;
    noisy[i] = tone + noise;
  }

  const params = createNeutralParams();
  params.gate.enabled = true;
  params.gate.useCustomNoisePrint = true;
  params.gate.noiseStartSec = 0.0;
  params.gate.noiseEndSec = 0.35;
  params.gate.thresholdDb = 8;
  params.gate.reductionDb = 30;
  params.gate.kneeDb = 4;
  params.gate.smoothing = 0.3;

  const out = runArchaeologyPipeline([noisy], sr, params);

  // Measure RMS inside quiet lead-in (0.05s..0.30s) before & after gating
  const rmsRange = (arr: Float32Array, a: number, b: number) => {
    let s = 0;
    const sIdx = Math.floor(a * sr);
    const eIdx = Math.floor(b * sr);
    for (let i = sIdx; i < eIdx; i++) s += arr[i] * arr[i];
    return Math.sqrt(s / (eIdx - sIdx));
  };
  const quietDry = rmsRange(noisy, 0.05, 0.3);
  const quietWet = rmsRange(out.wetMono, 0.05, 0.3);
  const dropDb = 20 * Math.log10(quietDry / Math.max(quietWet, 1e-12));
  assert.ok(dropDb > 20, `Expected >20 dB noise floor reduction, got ${dropDb.toFixed(1)} dB`);

  // Tone region must remain strongly intact
  const toneDry = rmsRange(noisy, 0.55, 0.75);
  const toneWet = rmsRange(out.wetMono, 0.55, 0.75);
  const toneLossDb = 20 * Math.log10(toneWet / toneDry);
  assert.ok(Math.abs(toneLossDb) < 1.5, `Expected tone preserved within 1.5 dB, got ${toneLossDb.toFixed(2)} dB`);
});

test('Tape degradation is deterministic and stays bounded with quantization/decimation', () => {
  const sr = 22050;
  const sig = new Float64Array(4096);
  for (let i = 0; i < sig.length; i++) sig[i] = 0.5 * Math.sin((2 * Math.PI * 330 * i) / sr);
  const params = createNeutralParams().tape;
  params.enabled = true;
  params.wowDepth = 0.4;
  params.flutterDepth = 0.25;
  params.saturation = 0.5;
  params.bitDepth = 6;
  params.dither = true;
  params.decimateFactor = 4;
  params.crackle = 0.3;
  params.hiss = 0.15;

  const run1 = applyTapeDegrade(sig, sr, params, 0);
  const run2 = applyTapeDegrade(sig, sr, params, 0);
  assert.equal(maxAbsError(run1, run2), 0, 'seeded tape degrade must be bit-identical');

  // Verify sample-and-hold decimation steps of 4
  for (let i = 0; i < run1.length - 4; i += 4) {
    assert.equal(run1[i], run1[i + 1]);
    assert.equal(run1[i], run1[i + 2]);
    assert.equal(run1[i], run1[i + 3]);
    assert.ok(Math.abs(run1[i]) <= 1.0);
  }
});

test('RIFF/WAVE 16-bit and 24-bit encoders write valid headers and round-trip cleanly', () => {
  const sr = 44100;
  const len = 1024;
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    left[i] = 0.75 * Math.sin((2 * Math.PI * 440 * i) / sr);
    right[i] = -0.5 * Math.cos((2 * Math.PI * 880 * i) / sr);
  }

  for (const bitDepth of [16, 24] as const) {
    const wavBuf = encodeWav([left, right], sr, bitDepth, false);
    const hdr = parseWavHeader(wavBuf);
    assert.equal(hdr.riff, 'RIFF');
    assert.equal(hdr.wave, 'WAVE');
    assert.equal(hdr.audioFormat, 1);
    assert.equal(hdr.numChannels, 2);
    assert.equal(hdr.sampleRate, sr);
    assert.equal(hdr.bitsPerSample, bitDepth);
    assert.equal(hdr.blockAlign, 2 * (bitDepth / 8));
    assert.equal(hdr.byteRate, sr * hdr.blockAlign);
    assert.equal(hdr.numFrames, len);
    assert.equal(wavBuf.byteLength, 44 + len * hdr.blockAlign);

    const decoded = decodeWavPcm(wavBuf);
    // Allow 1.5 LSB to account for asymmetric signed PCM full-scale (+(2^(b-1)-1) vs -2^(b-1))
    const tol = bitDepth === 16 ? 1.5 / 32768 : 1.5 / 8388608;
    assert.ok(maxAbsError(left, decoded.channels[0]) <= tol);
    assert.ok(maxAbsError(right, decoded.channels[1]) <= tol);
  }

  assert.throws(() => parseWavHeader(new ArrayBuffer(12)), RangeError);
});

test('All synthetic specimens, forensic report JSON, and SVG spectrogram snapshot succeed', () => {
  assert.ok(SPECIMEN_CATALOG.length >= 5);
  for (const spec of SPECIMEN_CATALOG) {
    const gen = generateSpecimen(spec.id);
    assert.ok(gen.channels[0].length > spec.sampleRate);
    for (let i = 0; i < gen.channels[0].length; i++) {
      assert.ok(Number.isFinite(gen.channels[0][i]));
      assert.ok(Math.abs(gen.channels[0][i]) <= 1.0);
    }
  }

  const specimen = generateSpecimen('vinyl-formant');
  const params = createNeutralParams();
  params.fossil.enabled = true;
  params.fossil.humNotchMode = '60';
  const output = runArchaeologyPipeline(specimen.channels, specimen.sampleRate, params);
  const dryStft = computeSTFT(specimen.channels[0], {
    fftSize: params.fftSize,
    hopSize: params.hopSize,
    sampleRate: specimen.sampleRate,
  });
  const dryF = extractAudioFeatures(specimen.channels[0], specimen.sampleRate, dryStft);
  const wetF = extractAudioFeatures(output.wetMono, specimen.sampleRate, output.wetStft);

  const report = generateForensicReport({
    sourceName: specimen.meta.name,
    sourceKind: 'specimen',
    channels: 1,
    dryMono: output.dryMono,
    params,
    stft: output.wetStft,
    stages: output.stages,
    dryFeatures: dryF,
    wetFeatures: wetF,
  });
  assert.equal(report.schema, 'spectral-archeology/forensic-report@2.0');
  assert.equal(report.source.fnv1aHash.length, 8);
  assert.ok(Number.isFinite(report.dryMetrics.spectralCentroidHz));

  const svg = generateSpectrogramSvg(output.wetStft, wetF, {
    title: 'Test <Specimen>',
    colormap: 'obsidian-amber',
    dynamicRangeDb: 75,
    freqScale: 'log',
    showCentroid: true,
  });
  assert.ok(svg.startsWith('<?xml version="1.0"'));
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('Test &lt;Specimen&gt;')); // XML-escaped safely
  assert.ok(!svg.includes('<Specimen>'));
});

test('60 Hz hum notch strongly attenuates mains hum while preserving midband tone', () => {
  const sr = 22050;
  const len = 16384;
  const signal = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    signal[i] = 0.4 * Math.sin(2 * Math.PI * 60 * t) + 0.4 * Math.sin(2 * Math.PI * 1000 * t);
  }
  const params = createNeutralParams();
  params.fftSize = 2048;
  params.hopSize = 512;
  params.fossil.enabled = true;
  params.fossil.lowCutHz = 20;
  params.fossil.highCutHz = 10000;
  params.fossil.humNotchMode = '60';
  params.fossil.humNotchDepthDb = 40;
  params.fossil.humNotchHarmonics = 4;

  const out = runArchaeologyPipeline([signal], sr, params);
  const dryStft = computeSTFT(signal, { fftSize: 2048, hopSize: 512, sampleRate: sr });
  const bin60 = Math.round((60 * 2048) / sr);
  const bin1k = Math.round((1000 * 2048) / sr);

  const avgBin = (stft: ReturnType<typeof computeSTFT>, k: number) => {
    let s = 0;
    for (let m = 2; m < stft.numFrames - 2; m++) s += stft.magnitudes[m * stft.numBins + k];
    return s / Math.max(1, stft.numFrames - 4);
  };
  const humDropDb = 20 * Math.log10(avgBin(dryStft, bin60) / Math.max(avgBin(out.wetStft, bin60), 1e-12));
  const toneShiftDb = 20 * Math.log10(avgBin(out.wetStft, bin1k) / avgBin(dryStft, bin1k));
  assert.ok(humDropDb > 25, `Expected >25 dB 60Hz hum attenuation, got ${humDropDb.toFixed(1)} dB`);
  assert.ok(Math.abs(toneShiftDb) < 0.5, `Expected 1kHz untouched, got ${toneShiftDb.toFixed(2)} dB`);
});

test('WAV parser handles JUNK/metadata chunks and encoder safely clamps NaN/overflow', () => {
  // Verify NaN and >1.0 samples clamp cleanly without wrapping
  const dirty = new Float32Array([Number.NaN, 2.5, -3.1, 0.0]);
  const encoded = encodeWav([dirty], 22050, 16, false);
  const decoded = decodeWavPcm(encoded);
  assert.equal(decoded.channels[0][0], 0);
  assert.ok(decoded.channels[0][1] > 0.999);
  assert.ok(decoded.channels[0][2] <= -0.999);

  // Build synthetic WAV containing a 6-byte JUNK chunk between fmt and data
  const base = new Uint8Array(encoded);
  const junkChunk = new Uint8Array([
    0x4a, 0x55, 0x4e, 0x4b, // "JUNK"
    0x06, 0x00, 0x00, 0x00, // size = 6 (even)
    0x01, 0x02, 0x03, 0x04, 0x05, 0x06,
  ]);
  const combined = new Uint8Array(base.length + junkChunk.length);
  combined.set(base.subarray(0, 36), 0);
  combined.set(junkChunk, 36);
  combined.set(base.subarray(36), 36 + junkChunk.length);
  const cView = new DataView(combined.buffer);
  cView.setUint32(4, combined.length - 8, true);

  const parsed = decodeWavPcm(combined.buffer);
  assert.equal(parsed.header.numFrames, 4);
  assert.equal(parsed.header.dataOffset, 36 + junkChunk.length + 8);
  assert.ok(parsed.channels[0][1] > 0.999);
});

test('Harmonic isolator keeps pitched overtones and phase-coherent freeze sustains energy', () => {
  const sr = 22050;
  const len = 16384;
  const sig = new Float32Array(len);
  const f0 = 220;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    // Harmonic at 220 & 440 Hz plus off-harmonic tone at 311 Hz
    sig[i] =
      0.35 * Math.sin(2 * Math.PI * f0 * t) +
      0.25 * Math.sin(2 * Math.PI * 2 * f0 * t) +
      0.3 * Math.sin(2 * Math.PI * 311 * t);
  }

  const params = createNeutralParams();
  params.fftSize = 2048;
  params.hopSize = 512;
  params.fossil.enabled = true;
  params.fossil.harmonicIsolatorEnabled = true;
  params.fossil.fundamentalHz = f0;
  params.fossil.harmonicBandwidthHz = 24;
  params.fossil.harmonicReject = false;

  const iso = runArchaeologyPipeline([sig], sr, params);
  const bin220 = Math.round((220 * 2048) / sr);
  const bin311 = Math.round((311 * 2048) / sr);
  const avg = (stft: ReturnType<typeof computeSTFT>, k: number) => {
    let s = 0;
    for (let m = 2; m < stft.numFrames - 2; m++) s += stft.magnitudes[m * stft.numBins + k];
    return s / Math.max(1, stft.numFrames - 4);
  };
  const ratioDb = 20 * Math.log10(avg(iso.wetStft, bin220) / Math.max(avg(iso.wetStft, bin311), 1e-12));
  assert.ok(ratioDb > 18, `Expected harmonic 220Hz >18 dB above off-harmonic 311Hz, got ${ratioDb.toFixed(1)} dB`);

  // Phase-coherent Spectral Freeze at smear=0 preserves steady-state energy of a decaying impulse
  const decay = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    decay[i] = 0.7 * Math.exp(-t * 6.0) * Math.sin(2 * Math.PI * 440 * t);
  }
  const fParams = createNeutralParams();
  fParams.freeze.enabled = true;
  fParams.freeze.anchorNorm = 0.08;
  fParams.freeze.mix = 1.0;
  fParams.freeze.phaseSmear = 0.0;
  fParams.freeze.shimmer = 0.0;
  const frozen = runArchaeologyPipeline([decay], sr, fParams);
  let tailEnergy = 0;
  for (let i = Math.floor(len * 0.7); i < len; i++) tailEnergy += frozen.wetMono[i] * frozen.wetMono[i];
  const tailRms = Math.sqrt(tailEnergy / (len * 0.3));
  assert.ok(tailRms > 0.15, `Expected sustained frozen tail RMS >0.15, got ${tailRms.toFixed(3)}`);
});


