import React, { useEffect, useRef, useState } from 'react';
import { getColormapLut, type ColormapName } from '../dsp/colormaps.ts';
import { hzToNoteLabel, type AudioForensicFeatures } from '../dsp/features.ts';
import { magnitudeToDb, type STFTResult } from '../dsp/stft.ts';

export type SpectrogramViewMode = 'wet' | 'dry' | 'split';

interface SpectrogramCanvasProps {
  dryStft: STFTResult;
  wetStft: STFTResult;
  dryFeatures: AudioForensicFeatures;
  wetFeatures: AudioForensicFeatures;
  viewMode: SpectrogramViewMode;
  colormap: ColormapName;
  dynamicRangeDb: number;
  freqScale: 'linear' | 'log';
  showCentroid: boolean;
  showRolloff: boolean;
  showFundamental: boolean;
  currentTime: number;
  durationSec: number;
  noiseRegion: { active: boolean; start: number; end: number };
  freezeAnchorNorm: number | null;
  onSeek: (sec: number) => void;
  onCursorTimeChange: (sec: number | null) => void;
  onCaptureNoisePrint?: (start: number, end: number) => void;
}

interface CursorInfo {
  timeSec: number;
  freqHz: number;
  db: number;
  note: string;
}

function renderStftToImage(
  stft: STFTResult,
  targetCanvas: HTMLCanvasElement,
  colormap: ColormapName,
  dynamicRangeDb: number,
  freqScale: 'linear' | 'log',
): void {
  const width = Math.max(1, stft.numFrames);
  const height = 256;
  targetCanvas.width = width;
  targetCanvas.height = height;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const lut = getColormapLut(colormap);
  const minDb = -Math.abs(dynamicRangeDb);
  const invRange = 1 / Math.abs(minDb);

  const nyquist = stft.sampleRate * 0.5;
  const minLogHz = Math.max(20, stft.sampleRate / stft.fftSize);
  const logMin = Math.log(minLogHz);
  const logSpan = Math.log(Math.max(minLogHz + 1, nyquist)) - logMin;

  // Precompute pixel-row -> STFT bin lookup
  const rowBins = new Uint16Array(height);
  for (let y = 0; y < height; y++) {
    const fracFromBottom = 1 - y / Math.max(1, height - 1);
    let bin: number;
    if (freqScale === 'log') {
      const hz = Math.exp(logMin + fracFromBottom * logSpan);
      bin = Math.round((hz / nyquist) * (stft.numBins - 1));
    } else {
      bin = Math.round(fracFromBottom * (stft.numBins - 1));
    }
    rowBins[y] = Math.max(0, Math.min(stft.numBins - 1, bin));
  }

  for (let x = 0; x < width; x++) {
    const mOff = x * stft.numBins;
    for (let y = 0; y < height; y++) {
      const bin = rowBins[y];
      const mag = stft.magnitudes[mOff + bin];
      const db = magnitudeToDb(mag, bin, stft.numBins, stft.magScale);
      const norm = Math.max(0, Math.min(1, (db - minDb) * invRange));
      const lutIdx = Math.round(norm * 255) * 3;
      const pIdx = (y * width + x) * 4;
      data[pIdx] = lut[lutIdx];
      data[pIdx + 1] = lut[lutIdx + 1];
      data[pIdx + 2] = lut[lutIdx + 2];
      data[pIdx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export const SpectrogramCanvas: React.FC<SpectrogramCanvasProps> = ({
  dryStft,
  wetStft,
  dryFeatures,
  wetFeatures,
  viewMode,
  colormap,
  dynamicRangeDb,
  freqScale,
  showCentroid,
  showRolloff,
  showFundamental,
  currentTime,
  durationSec,
  noiseRegion,
  freezeAnchorNorm,
  onSeek,
  onCursorTimeChange,
  onCaptureNoisePrint,
}) => {
  const displayRef = useRef<HTMLCanvasElement>(null);
  const dryCacheRef = useRef<HTMLCanvasElement | null>(null);
  const wetCacheRef = useRef<HTMLCanvasElement | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<number | null>(null);

  const [canvasSize, setCanvasSize] = useState({ width: 960, height: 310 });
  const [cursor, setCursor] = useState<CursorInfo | null>(null);
  const [cursorNorm, setCursorNorm] = useState<{ x: number; y: number } | null>(null);
  const [dragRegion, setDragRegion] = useState<{ start: number; end: number } | null>(null);
  const [splitPos, setSplitPos] = useState(0.5);

  // Track responsive container dimensions
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(300, Math.round(entry.contentRect.width));
      const h = Math.max(200, Math.round(entry.contentRect.height));
      setCanvasSize({ width: w, height: h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-rasterize offscreen spectrogram caches only when STFT or display scale changes
  useEffect(() => {
    if (!dryCacheRef.current) dryCacheRef.current = document.createElement('canvas');
    if (!wetCacheRef.current) wetCacheRef.current = document.createElement('canvas');
    renderStftToImage(dryStft, dryCacheRef.current, colormap, dynamicRangeDb, freqScale);
    renderStftToImage(wetStft, wetCacheRef.current, colormap, dynamicRangeDb, freqScale);
  }, [dryStft, wetStft, colormap, dynamicRangeDb, freqScale]);

  // Composite heatmap + axes + overlays
  useEffect(() => {
    const canvas = displayRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { width, height } = canvasSize;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#050609';
    ctx.fillRect(0, 0, width, height);

    const padL = 52;
    const padR = 14;
    const padT = 12;
    const padB = 26;
    const plotW = Math.max(10, width - padL - padR);
    const plotH = Math.max(10, height - padT - padB);

    const activeStft = viewMode === 'dry' ? dryStft : wetStft;
    const activeFeatures = viewMode === 'dry' ? dryFeatures : wetFeatures;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (viewMode === 'dry' && dryCacheRef.current) {
      ctx.drawImage(dryCacheRef.current, padL, padT, plotW, plotH);
    } else if (viewMode === 'wet' && wetCacheRef.current) {
      ctx.drawImage(wetCacheRef.current, padL, padT, plotW, plotH);
    } else if (dryCacheRef.current && wetCacheRef.current) {
      const splitX = padL + plotW * splitPos;
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW * splitPos, plotH);
      ctx.clip();
      ctx.drawImage(dryCacheRef.current, padL, padT, plotW, plotH);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, padT, plotW * (1 - splitPos), plotH);
      ctx.clip();
      ctx.drawImage(wetCacheRef.current, padL, padT, plotW, plotH);
      ctx.restore();

      // Split divider + badges
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(splitX, padT);
      ctx.lineTo(splitX, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(padL + 6, padT + 6, 36, 16);
      ctx.fillRect(splitX + 6, padT + 6, 36, 16);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('DRY', padL + 14, padT + 17);
      ctx.fillStyle = '#fbbf24';
      ctx.fillText('WET', splitX + 14, padT + 17);
    }

    const nyquist = activeStft.sampleRate * 0.5;
    const minLogHz = Math.max(20, activeStft.sampleRate / activeStft.fftSize);
    const logMin = Math.log(minLogHz);
    const logSpan = Math.log(Math.max(minLogHz + 1, nyquist)) - logMin;

    const hzToY = (hz: number) => {
      if (freqScale === 'log') {
        const clamped = Math.max(minLogHz, Math.min(nyquist, hz));
        const frac = (Math.log(clamped) - logMin) / logSpan;
        return padT + plotH * (1 - frac);
      }
      return padT + plotH * (1 - Math.max(0, Math.min(1, hz / nyquist)));
    };

    const safeDur = Math.max(0.01, durationSec);
    const timeToX = (t: number) => padL + Math.max(0, Math.min(1, t / safeDur)) * plotW;

    // Noise print region highlight
    const region = dragRegion ?? (noiseRegion.active ? { start: noiseRegion.start, end: noiseRegion.end } : null);
    if (region && region.end > region.start) {
      const rx0 = timeToX(region.start);
      const rx1 = timeToX(region.end);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.fillRect(rx0, padT, rx1 - rx0, plotH);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx0, padT, rx1 - rx0, plotH);
    }

    // Frequency grid + ticks
    const ticks =
      freqScale === 'log'
        ? [50, 100, 200, 500, 1000, 2000, 4000, 8000].filter((f) => f <= nyquist)
        : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * nyquist));
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const hz of ticks) {
      const y = hzToY(hz);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#9aa6b8';
      const label = hz >= 1000 ? `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)}k` : `${hz}`;
      ctx.fillText(label, padL - 6, y);
    }

    // Time grid + ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const timeTicks = 6;
    for (let i = 0; i <= timeTicks; i++) {
      const sec = (i / timeTicks) * safeDur;
      const x = padL + (i / timeTicks) * plotW;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.moveTo(x, padT + plotH);
      ctx.lineTo(x, padT + plotH + 4);
      ctx.stroke();
      ctx.fillStyle = '#9aa6b8';
      ctx.fillText(`${sec.toFixed(1)}s`, x, padT + plotH + 7);
    }

    // Feature trace overlays — in split mode, clip Dry traces to left and Wet traces to right
    const drawTraces = (features: AudioForensicFeatures, clipX: number, clipW: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX, padT, clipW, plotH);
      ctx.clip();

      const ff = features.frameFeatures;
      if (showRolloff && ff.rolloffHz.length > 1) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        for (let i = 0; i < ff.rolloffHz.length; i++) {
          const x = padL + (i / Math.max(1, ff.rolloffHz.length - 1)) * plotW;
          const y = hzToY(ff.rolloffHz[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (showCentroid && ff.centroidHz.length > 1) {
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.92)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        for (let i = 0; i < ff.centroidHz.length; i++) {
          const x = padL + (i / Math.max(1, ff.centroidHz.length - 1)) * plotW;
          const y = hzToY(ff.centroidHz[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (showFundamental && ff.fundamentalHz.length > 1) {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.92)';
        for (let i = 0; i < ff.fundamentalHz.length; i++) {
          const f0 = ff.fundamentalHz[i];
          if (f0 < 30) continue;
          const x = padL + (i / Math.max(1, ff.fundamentalHz.length - 1)) * plotW;
          const y = hzToY(f0);
          ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
        }
      }
      ctx.restore();
    };

    if (viewMode === 'split') {
      const splitX = padL + plotW * splitPos;
      drawTraces(dryFeatures, padL, plotW * splitPos);
      drawTraces(wetFeatures, splitX, plotW * (1 - splitPos));
    } else {
      drawTraces(activeFeatures, padL, plotW);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    // Freeze anchor marker
    if (freezeAnchorNorm !== null) {
      const fx = padL + Math.max(0, Math.min(1, freezeAnchorNorm)) * plotW;
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.95)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 2]);
      ctx.beginPath();
      ctx.moveTo(fx, padT);
      ctx.lineTo(fx, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e879f9';
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('FREEZE', fx + 4, padT + 10);
    }

    // Playhead
    const px = timeToX(currentTime);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(px, padT);
    ctx.lineTo(px, padT + plotH);
    ctx.stroke();

    // Crosshair
    if (cursorNorm) {
      const cx = padL + cursorNorm.x * plotW;
      const cy = padT + cursorNorm.y * plotH;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padT);
      ctx.lineTo(cx, padT + plotH);
      ctx.moveTo(padL, cy);
      ctx.lineTo(padL + plotW, cy);
      ctx.stroke();
    }

    ctx.restore();

    // Plot border
    ctx.strokeStyle = '#2a3345';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
  }, [
    canvasSize,
    viewMode,
    dryStft,
    wetStft,
    dryFeatures,
    wetFeatures,
    colormap,
    dynamicRangeDb,
    freqScale,
    showCentroid,
    showRolloff,
    showFundamental,
    currentTime,
    durationSec,
    noiseRegion,
    dragRegion,
    freezeAnchorNorm,
    cursorNorm,
    splitPos,
  ]);

  const mapPointer = (clientX: number, clientY: number) => {
    const box = boxRef.current;
    if (!box) return null;
    const rect = box.getBoundingClientRect();
    const padL = 52;
    const padR = 14;
    const padT = 12;
    const padB = 26;
    const plotW = Math.max(10, rect.width - padL - padR);
    const plotH = Math.max(10, rect.height - padT - padB);
    const nx = Math.max(0, Math.min(1, (clientX - rect.left - padL) / plotW));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top - padT) / plotH));

    const activeStft = viewMode === 'dry' ? dryStft : wetStft;
    const nyquist = activeStft.sampleRate * 0.5;
    const minLogHz = Math.max(20, activeStft.sampleRate / activeStft.fftSize);
    const fracBottom = 1 - ny;
    const freqHz =
      freqScale === 'log'
        ? Math.exp(Math.log(minLogHz) + fracBottom * (Math.log(nyquist) - Math.log(minLogHz)))
        : fracBottom * nyquist;
    const timeSec = nx * durationSec;
    const frameIdx = Math.min(activeStft.numFrames - 1, Math.floor(nx * activeStft.numFrames));
    const bin = Math.min(activeStft.numBins - 1, Math.max(0, Math.round((freqHz / nyquist) * (activeStft.numBins - 1))));
    const mag = activeStft.magnitudes[frameIdx * activeStft.numBins + bin];
    const db = magnitudeToDb(mag, bin, activeStft.numBins, activeStft.magScale);

    return { nx, ny, timeSec, freqHz, db };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = mapPointer(e.clientX, e.clientY);
    if (!p) return;
    if (viewMode === 'split' && e.button === 0 && !e.shiftKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setSplitPos(p.nx);
      dragStartRef.current = p.timeSec;
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = p.timeSec;
    setDragRegion(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = mapPointer(e.clientX, e.clientY);
    if (!p) return;
    setCursorNorm({ x: p.nx, y: p.ny });
    setCursor({
      timeSec: p.timeSec,
      freqHz: p.freqHz,
      db: p.db,
      note: hzToNoteLabel(p.freqHz),
    });
    onCursorTimeChange(p.timeSec);

    if (dragStartRef.current !== null) {
      if (viewMode === 'split' && !e.shiftKey) {
        setSplitPos(p.nx);
      } else {
        const s = Math.min(dragStartRef.current, p.timeSec);
        const en = Math.max(dragStartRef.current, p.timeSec);
        if (en - s >= 0.08) setDragRegion({ start: s, end: en });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const p = mapPointer(e.clientX, e.clientY);
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!p || start === null) {
      setDragRegion(null);
      return;
    }
    if (viewMode === 'split' && !e.shiftKey) {
      setDragRegion(null);
      return;
    }
    const s = Math.min(start, p.timeSec);
    const en = Math.max(start, p.timeSec);
    setDragRegion(null);
    if (en - s < 0.08) {
      onSeek(p.timeSec);
    } else if (onCaptureNoisePrint) {
      onCaptureNoisePrint(s, en);
    }
  };

  return (
    <div className="spectrogram-wrap">
      <div
        ref={boxRef}
        className="spectrogram-canvas-box"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setCursorNorm(null);
          setCursor(null);
          onCursorTimeChange(null);
        }}
        role="img"
        aria-label="Interactive STFT spectrogram heatmap"
      >
        <canvas ref={displayRef} />
      </div>
      <div className="cursor-hud">
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>
            T <strong>{cursor ? `${cursor.timeSec.toFixed(3)}s` : `${currentTime.toFixed(3)}s`}</strong>
          </span>
          <span>
            FREQ <strong>{cursor ? `${Math.round(cursor.freqHz)} Hz` : '—'}</strong>
          </span>
          <span>
            PITCH <strong>{cursor ? cursor.note : '—'}</strong>
          </span>
          <span>
            MAG <strong>{cursor ? `${cursor.db.toFixed(1)} dBFS` : '—'}</strong>
          </span>
        </div>
        <div className="spectrogram-legend">
          <span className="legend-chip">
            <span className="legend-swatch" style={{ background: '#22d3ee' }} />
            Centroid
          </span>
          <span className="legend-chip">
            <span className="legend-swatch" style={{ background: '#f59e0b' }} />
            Rolloff 85%
          </span>
          <span className="legend-chip">
            <span className="legend-swatch" style={{ background: '#10b981' }} />
            f0 HPS
          </span>
          <span style={{ color: '#6c7789' }}>
            {viewMode === 'split'
              ? 'Drag to sweep Dry/Wet divider · Shift-Drag to capture noise print'
              : 'Click: Seek · Drag: Capture Noise Print'}
          </span>
        </div>
      </div>
    </div>
  );
};
