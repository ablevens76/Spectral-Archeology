import React, { useEffect, useRef } from 'react';
import { buildFossilGainCurve, type ArchaeologyRackParams } from '../dsp/processors.ts';
import { magnitudeToDb, type STFTResult } from '../dsp/stft.ts';

interface SpectrumSlicePanelProps {
  dryStft: STFTResult;
  wetStft: STFTResult;
  noiseProfileBins: Float64Array | null;
  params: ArchaeologyRackParams;
  inspectTimeSec: number;
  durationSec: number;
  dynamicRangeDb: number;
  freqScale: 'linear' | 'log';
}

/**
 * Displays an instantaneous cross-section FFT spectrum at the playhead or cursor:
 * Dry baseline (dashed slate), Wet output (amber), Noise Print floor (magenta),
 * and Fossil Filter response curve (cyan).
 */
export const SpectrumSlicePanel: React.FC<SpectrumSlicePanelProps> = ({
  dryStft,
  wetStft,
  noiseProfileBins,
  params,
  inspectTimeSec,
  durationSec,
  dynamicRangeDb,
  freqScale,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const padL = 38;
    const padR = 12;
    const padT = 16;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, w, h);

    const minDb = -Math.abs(dynamicRangeDb);
    const maxDb = 0;
    const nyquist = wetStft.sampleRate * 0.5;
    const minLogHz = Math.max(20, wetStft.sampleRate / wetStft.fftSize);
    const logMin = Math.log(minLogHz);
    const logSpan = Math.log(Math.max(minLogHz + 1, nyquist)) - logMin;

    const freqToX = (hz: number) => {
      if (freqScale === 'log') {
        const clamped = Math.max(minLogHz, Math.min(nyquist, hz));
        return padL + ((Math.log(clamped) - logMin) / logSpan) * plotW;
      }
      return padL + Math.max(0, Math.min(1, hz / nyquist)) * plotW;
    };

    const dbToY = (db: number) => {
      const clamped = Math.max(minDb, Math.min(maxDb, db));
      return padT + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
    };

    // dB grid lines
    ctx.font = '9.5px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const db = maxDb - (i / steps) * (maxDb - minDb);
      const y = dbToY(db);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillStyle = '#6c7789';
      ctx.fillText(`${Math.round(db)}`, padL - 5, y);
    }

    // Frequency ticks
    const fTicks =
      freqScale === 'log'
        ? [100, 300, 1000, 3000, 8000].filter((f) => f <= nyquist)
        : [0, 0.5, 1].map((t) => Math.round(t * nyquist));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const f of fTicks) {
      const x = freqToX(Math.max(f, freqScale === 'log' ? minLogHz : 0));
      ctx.fillStyle = '#6c7789';
      const label = f >= 1000 ? `${(f / 1000).toFixed(f % 1000 === 0 ? 0 : 1)}k` : `${f}`;
      ctx.fillText(label, x, padT + plotH + 7);
    }

    const normTime = durationSec > 0 ? Math.max(0, Math.min(1, inspectTimeSec / durationSec)) : 0;
    const dryFrame = Math.min(dryStft.numFrames - 1, Math.floor(normTime * dryStft.numFrames));
    const wetFrame = Math.min(wetStft.numFrames - 1, Math.floor(normTime * wetStft.numFrames));

    const drawCurve = (
      stft: STFTResult,
      frameIdx: number,
      stroke: string,
      width: number,
      dashed = false,
      fill?: string,
    ) => {
      const mOff = frameIdx * stft.numBins;
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();

      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.beginPath();
      for (let k = 1; k < stft.numBins; k++) {
        const db = magnitudeToDb(stft.magnitudes[mOff + k], k, stft.numBins, stft.magScale);
        const x = freqToX(stft.frequencies[k]);
        const y = dbToY(db);
        if (k === 1) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      if (fill) {
        ctx.lineTo(padL + plotW, padT + plotH);
        ctx.lineTo(padL, padT + plotH);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.restore();
    };

    // Dry curve
    drawCurve(dryStft, dryFrame, 'rgba(148, 163, 184, 0.55)', 1.2, true);
    // Wet curve with soft amber glow fill
    drawCurve(wetStft, wetFrame, '#f59e0b', 1.9, false, 'rgba(245, 158, 11, 0.14)');

    // Noise print curve if available
    if (noiseProfileBins && noiseProfileBins.length === wetStft.numBins && params.gate.enabled) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      for (let k = 1; k < wetStft.numBins; k++) {
        const db = magnitudeToDb(noiseProfileBins[k], k, wetStft.numBins, wetStft.magScale);
        const x = freqToX(wetStft.frequencies[k]);
        const y = dbToY(db + params.gate.thresholdDb);
        if (k === 1) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Fossil filter response overlay
    if (params.fossil.enabled) {
      const curve = buildFossilGainCurve(wetStft.frequencies, params.fossil);
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, plotW, plotH);
      ctx.clip();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let k = 1; k < wetStft.numBins; k++) {
        const x = freqToX(wetStft.frequencies[k]);
        const y = padT + (1 - Math.max(0, Math.min(1, curve[k]))) * plotH;
        if (k === 1) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = '#263042';
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);
  }, [dryStft, wetStft, noiseProfileBins, params, inspectTimeSec, durationSec, dynamicRangeDb, freqScale]);

  return (
    <div className="rack-card slice-panel">
      <div className="rack-toolbar">
        <span className="section-label">FFT Slice @ {inspectTimeSec.toFixed(2)}s</span>
        <span className="mono" style={{ fontSize: 10, color: '#6c7789' }}>
          N={wetStft.fftSize}
        </span>
      </div>
      <div className="slice-canvas-box">
        <canvas ref={canvasRef} width={320} height={268} />
      </div>
      <div className="cursor-hud" style={{ fontSize: 10 }}>
        <span className="legend-chip">
          <span className="legend-swatch" style={{ background: '#94a3b8' }} /> Dry
        </span>
        <span className="legend-chip">
          <span className="legend-swatch" style={{ background: '#f59e0b' }} /> Wet
        </span>
        <span className="legend-chip">
          <span className="legend-swatch" style={{ background: '#e879f9' }} /> Gate Thr
        </span>
        <span className="legend-chip">
          <span className="legend-swatch" style={{ background: '#22d3ee' }} /> Filter
        </span>
      </div>
    </div>
  );
};
