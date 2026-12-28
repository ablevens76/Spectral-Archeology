/**
 * Standalone forensic exports:
 *  - Versioned Forensic JSON Report with deterministic FNV-1a buffer hash & dry/wet deltas
 *  - Vector SVG Spectrogram Snapshot with labeled Hz/Time axes, colorbar legend, and centroid trace
 */

import { COLORMAP_LABELS, COLORMAP_STOPS, sampleColormapCss, type ColormapName } from './colormaps.ts';
import type { AudioForensicFeatures } from './features.ts';
import type { ArchaeologyRackParams, PipelineStageMetric } from './processors.ts';
import { magnitudeToDb, type STFTResult } from './stft.ts';

export interface ForensicReportPayload {
  schema: 'spectral-archeology/forensic-report@2.0';
  generatedAt: string;
  source: {
    name: string;
    kind: 'specimen' | 'file';
    sampleRate: number;
    channels: number;
    durationSec: number;
    fnv1aHash: string;
  };
  analysisConfig: {
    fftSize: number;
    hopSize: number;
    overlapPercent: number;
    windowType: string;
    numFrames: number;
    frequencyResolutionHz: number;
    timeResolutionMs: number;
  };
  processingRack: ArchaeologyRackParams;
  stages: PipelineStageMetric[];
  dryMetrics: Omit<AudioForensicFeatures, 'frameFeatures'>;
  wetMetrics: Omit<AudioForensicFeatures, 'frameFeatures'>;
  deltas: {
    rmsDbChange: number;
    crestFactorDbChange: number;
    centroidShiftHz: number;
    rolloffShiftHz: number;
    flatnessDelta: number;
    entropyDelta: number;
    noiseFloorDeltaDb: number;
    snrDeltaDb: number;
  };
  scientificNotes: string[];
}

export function computeBufferFingerprint(signal: Float32Array): string {
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(signal.length / 4096));
  for (let i = 0; i < signal.length; i += step) {
    const quantized = Math.round(Math.max(-1, Math.min(1, signal[i])) * 32767) & 0xffff;
    hash ^= quantized;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function stripFrames(f: AudioForensicFeatures): Omit<AudioForensicFeatures, 'frameFeatures'> {
  const { frameFeatures: _ignored, ...rest } = f;
  return rest;
}

export function generateForensicReport(opts: {
  sourceName: string;
  sourceKind: 'specimen' | 'file';
  channels: number;
  dryMono: Float32Array;
  params: ArchaeologyRackParams;
  stft: STFTResult;
  stages: PipelineStageMetric[];
  dryFeatures: AudioForensicFeatures;
  wetFeatures: AudioForensicFeatures;
}): ForensicReportPayload {
  const { sourceName, sourceKind, channels, dryMono, params, stft, stages, dryFeatures, wetFeatures } =
    opts;
  const round = (v: number, digits = 4) => Number(v.toFixed(digits));

  return {
    schema: 'spectral-archeology/forensic-report@2.0',
    generatedAt: new Date().toISOString(),
    source: {
      name: sourceName,
      kind: sourceKind,
      sampleRate: stft.sampleRate,
      channels,
      durationSec: round(dryFeatures.durationSec, 4),
      fnv1aHash: computeBufferFingerprint(dryMono),
    },
    analysisConfig: {
      fftSize: stft.fftSize,
      hopSize: stft.hopSize,
      overlapPercent: round((1 - stft.hopSize / stft.fftSize) * 100, 1),
      windowType: stft.windowType,
      numFrames: stft.numFrames,
      frequencyResolutionHz: round(stft.sampleRate / stft.fftSize, 2),
      timeResolutionMs: round((stft.hopSize / stft.sampleRate) * 1000, 2),
    },
    processingRack: params,
    stages,
    dryMetrics: stripFrames(dryFeatures),
    wetMetrics: stripFrames(wetFeatures),
    deltas: {
      rmsDbChange: round(wetFeatures.rmsDb - dryFeatures.rmsDb, 2),
      crestFactorDbChange: round(wetFeatures.crestFactorDb - dryFeatures.crestFactorDb, 2),
      centroidShiftHz: round(wetFeatures.spectralCentroidHz - dryFeatures.spectralCentroidHz, 1),
      rolloffShiftHz: round(wetFeatures.spectralRolloffHz - dryFeatures.spectralRolloffHz, 1),
      flatnessDelta: round(wetFeatures.spectralFlatness - dryFeatures.spectralFlatness, 4),
      entropyDelta: round(wetFeatures.spectralEntropy - dryFeatures.spectralEntropy, 4),
      noiseFloorDeltaDb: round(wetFeatures.estimatedNoiseFloorDb - dryFeatures.estimatedNoiseFloorDb, 2),
      snrDeltaDb: round(wetFeatures.estimatedSnrDb - dryFeatures.estimatedSnrDb, 2),
    },
    scientificNotes: [
      'STFT uses DFT-even (periodic) analysis/synthesis windows with WOLA normalization.',
      'Spectral flatness is Wiener entropy (geometric/arithmetic mean of power spectrum; 0=tonal, 1=white noise).',
      'Fundamental f0 merges normalized autocorrelation with Harmonic Product Spectrum (4 harmonics).',
      'Noise floor estimate uses 15th vs 90th frame-RMS percentile proxy; spectral gate uses 20th-percentile bin floor or user-captured noise print.',
    ],
  };
}

function escapeXml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export interface SvgSnapshotOptions {
  title: string;
  subtitle?: string;
  colormap: ColormapName;
  dynamicRangeDb: number;
  freqScale: 'linear' | 'log';
  showCentroid: boolean;
  maxCols?: number;
  maxRows?: number;
}

/**
 * Generates a crisp standalone SVG spectrogram snapshot suitable for docs, papers, or sharing.
 */
export function generateSpectrogramSvg(
  stft: STFTResult,
  features: AudioForensicFeatures,
  options: SvgSnapshotOptions,
): string {
  const width = 1040;
  const height = 520;
  const padL = 70;
  const padR = 88;
  const padT = 66;
  const padB = 56;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const cols = Math.min(options.maxCols ?? 160, Math.max(1, stft.numFrames));
  const rows = Math.min(options.maxRows ?? 88, Math.max(1, stft.numBins));
  const cellW = plotW / cols;
  const cellH = plotH / rows;

  const nyquist = stft.sampleRate * 0.5;
  const minLogHz = Math.max(20, stft.sampleRate / stft.fftSize);
  const logMin = Math.log(minLogHz);
  const logMax = Math.log(nyquist);

  const rowToBin = (rowFromBottom: number): number => {
    const frac = (rowFromBottom + 0.5) / rows;
    if (options.freqScale === 'log') {
      const hz = Math.exp(logMin + frac * (logMax - logMin));
      return Math.max(0, Math.min(stft.numBins - 1, Math.round((hz / nyquist) * (stft.numBins - 1))));
    }
    return Math.max(0, Math.min(stft.numBins - 1, Math.round(frac * (stft.numBins - 1))));
  };

  const hzToY = (hz: number): number => {
    if (options.freqScale === 'log') {
      const clamped = Math.max(minLogHz, Math.min(nyquist, hz));
      const frac = (Math.log(clamped) - logMin) / (logMax - logMin);
      return padT + plotH * (1 - frac);
    }
    const frac = Math.max(0, Math.min(1, hz / nyquist));
    return padT + plotH * (1 - frac);
  };

  const minDb = -Math.abs(options.dynamicRangeDb);
  const rects: string[] = [];

  for (let c = 0; c < cols; c++) {
    const frameIdx = Math.min(stft.numFrames - 1, Math.floor((c / cols) * stft.numFrames));
    const mOff = frameIdx * stft.numBins;
    const x = padL + c * cellW;

    for (let r = 0; r < rows; r++) {
      const bin = rowToBin(r);
      const db = magnitudeToDb(stft.magnitudes[mOff + bin], bin, stft.numBins, stft.magScale);
      const norm = Math.max(0, Math.min(1, (db - minDb) / -minDb));
      if (norm <= 0.015) continue; // rely on dark plot backdrop for clean compact SVG
      const y = padT + plotH - (r + 1) * cellH;
      rects.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cellW + 0.35).toFixed(1)}" height="${(cellH + 0.35).toFixed(1)}" fill="${sampleColormapCss(options.colormap, norm)}"/>`,
      );
    }
  }

  // Frequency axis ticks
  const freqTicks =
    options.freqScale === 'log'
      ? [50, 100, 200, 500, 1000, 2000, 4000, 8000].filter((f) => f <= nyquist)
      : [0, 0.25, 0.5, 0.75, 1.0].map((t) => Math.round(t * nyquist));

  const freqTickSvg = freqTicks
    .map((f) => {
      const y = hzToY(Math.max(f, options.freqScale === 'log' ? minLogHz : 0));
      const label = f >= 1000 ? `${(f / 1000).toFixed(f % 1000 === 0 ? 0 : 1)}k` : `${f}`;
      return `<line x1="${padL - 5}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="#ffffff" stroke-opacity="0.08" stroke-dasharray="3 4"/><text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#9ca3af" font-size="11" font-family="ui-monospace, monospace">${label} Hz</text>`;
    })
    .join('');

  // Time axis ticks
  const dur = Math.max(0.01, features.durationSec);
  const timeTicks = 6;
  const timeTickSvg = Array.from({ length: timeTicks + 1 }, (_, i) => {
    const frac = i / timeTicks;
    const x = padL + frac * plotW;
    const sec = (frac * dur).toFixed(2);
    return `<line x1="${x.toFixed(1)}" y1="${padT + plotH}" x2="${x.toFixed(1)}" y2="${padT + plotH + 6}" stroke="#4b5563"/><text x="${x.toFixed(1)}" y="${padT + plotH + 22}" text-anchor="middle" fill="#9ca3af" font-size="11" font-family="ui-monospace, monospace">${sec}s</text>`;
  }).join('');

  // Optional spectral centroid curve
  let centroidSvg = '';
  if (options.showCentroid && features.frameFeatures.centroidHz.length > 1) {
    const pts: string[] = [];
    const fc = features.frameFeatures.centroidHz;
    for (let i = 0; i < fc.length; i += Math.max(1, Math.floor(fc.length / 180))) {
      const x = padL + (i / Math.max(1, fc.length - 1)) * plotW;
      const y = hzToY(fc[i]);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    centroidSvg = `<polyline points="${pts.join(' ')}" fill="none" stroke="#22d3ee" stroke-width="1.8" stroke-opacity="0.9"/>`;
  }

  // Colorbar gradient stops
  const stops = COLORMAP_STOPS[options.colormap]
    .slice()
    .reverse()
    .map((s) => `<stop offset="${((1 - s.t) * 100).toFixed(0)}%" stop-color="rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]})"/>`)
    .join('');

  const subtitle =
    options.subtitle ??
    `${stft.sampleRate} Hz · FFT ${stft.fftSize} (${stft.windowType}) · ${COLORMAP_LABELS[options.colormap]} · Centroid ${Math.round(features.spectralCentroidHz)} Hz · Flatness ${features.spectralFlatness.toFixed(3)}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <linearGradient id="cbar" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient>
    <clipPath id="plotClip"><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}"/></clipPath>
  </defs>
  <rect width="${width}" height="${height}" fill="#090b10"/>
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="${sampleColormapCss(options.colormap, 0)}" stroke="#262c38" stroke-width="1"/>
  <text x="${padL}" y="28" fill="#f3f4f6" font-size="18" font-weight="700" font-family="ui-sans-serif, system-ui, sans-serif">${escapeXml(options.title)}</text>
  <text x="${padL}" y="48" fill="#9ca3af" font-size="11.5" font-family="ui-monospace, monospace">${escapeXml(subtitle)}</text>
  <text x="${width - 20}" y="28" text-anchor="end" fill="#f59e0b" font-size="10.5" font-family="ui-monospace, monospace" letter-spacing="1.4">SPECTRAL ARCHEOLOGY v2.0</text>
  <g clip-path="url(#plotClip)">${rects.join('')}${centroidSvg}</g>
  ${freqTickSvg}
  ${timeTickSvg}
  <text x="${padL + plotW / 2}" y="${height - 12}" text-anchor="middle" fill="#6b7280" font-size="11" font-family="ui-monospace, monospace">TIME (SECONDS)</text>
  <rect x="${padL + plotW + 18}" y="${padT}" width="16" height="${plotH}" fill="url(#cbar)" stroke="#374151" stroke-width="1"/>
  <text x="${padL + plotW + 40}" y="${padT + 10}" fill="#d1d5db" font-size="10.5" font-family="ui-monospace, monospace">0 dB</text>
  <text x="${padL + plotW + 40}" y="${padT + plotH / 2 + 4}" fill="#9ca3af" font-size="10.5" font-family="ui-monospace, monospace">${Math.round(minDb / 2)} dB</text>
  <text x="${padL + plotW + 40}" y="${padT + plotH}" fill="#9ca3af" font-size="10.5" font-family="ui-monospace, monospace">${minDb} dB</text>
</svg>`;
}
