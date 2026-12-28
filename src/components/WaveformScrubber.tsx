import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerLoopState } from '../audio/player.ts';

interface WaveformScrubberProps {
  dryMono: Float32Array;
  wetMono: Float32Array;
  durationSec: number;
  currentTime: number;
  loop: PlayerLoopState;
  onSeek: (sec: number) => void;
  onSetLoop: (start: number, end: number) => void;
  onClearLoop: () => void;
}

function computePeaks(signal: Float32Array, bins: number): Float32Array {
  const out = new Float32Array(bins);
  if (signal.length === 0 || bins === 0) return out;
  const block = signal.length / bins;
  for (let i = 0; i < bins; i++) {
    const start = Math.floor(i * block);
    const end = Math.min(signal.length, Math.max(start + 1, Math.floor((i + 1) * block)));
    let max = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(signal[j]);
      if (a > max) max = a;
    }
    out[i] = max;
  }
  return out;
}

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00.00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${m}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

export const WaveformScrubber: React.FC<WaveformScrubberProps> = ({
  dryMono,
  wetMono,
  durationSec,
  currentTime,
  loop,
  onSeek,
  onSetLoop,
  onClearLoop,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<number | null>(null);
  const [previewLoop, setPreviewLoop] = useState<{ start: number; end: number } | null>(null);

  const dryPeaks = useMemo(() => computePeaks(dryMono, 560), [dryMono]);
  const wetPeaks = useMemo(() => computePeaks(wetMono, 560), [wetMono]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const mid = h / 2;

    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, w, h);

    // Subtle centerline & ticks
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(w, mid);
    ctx.stroke();

    const barW = w / dryPeaks.length;

    // Dry ghost envelope
    ctx.fillStyle = 'rgba(100, 116, 139, 0.35)';
    for (let i = 0; i < dryPeaks.length; i++) {
      const amp = dryPeaks[i] * (h * 0.46);
      ctx.fillRect(i * barW, mid - amp, Math.max(1, barW - 0.2), amp * 2);
    }

    // Wet active envelope
    ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
    for (let i = 0; i < wetPeaks.length; i++) {
      const amp = wetPeaks[i] * (h * 0.46);
      ctx.fillRect(i * barW, mid - amp, Math.max(1, barW - 0.2), amp * 2);
    }

    const safeDur = Math.max(0.001, durationSec);

    // Active or preview loop region
    const region = previewLoop ?? (loop.active ? { start: loop.start, end: loop.end } : null);
    if (region && region.end > region.start) {
      const x0 = (region.start / safeDur) * w;
      const x1 = (region.end / safeDur) * w;
      ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.fillRect(x0, 0, x1 - x0, h);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0, h);
      ctx.moveTo(x1, 0);
      ctx.lineTo(x1, h);
      ctx.stroke();
    }

    // Playhead
    const px = Math.max(0, Math.min(w, (currentTime / safeDur) * w));
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }, [dryPeaks, wetPeaks, durationSec, currentTime, loop, previewLoop]);

  const timeFromClientX = (clientX: number): number => {
    const box = boxRef.current;
    if (!box || durationSec <= 0) return 0;
    const rect = box.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return frac * durationSec;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.shiftKey) {
      onClearLoop();
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = timeFromClientX(e.clientX);
    dragStartRef.current = t;
    setPreviewLoop(null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current === null) return;
    const t = timeFromClientX(e.clientX);
    const start = Math.min(dragStartRef.current, t);
    const end = Math.max(dragStartRef.current, t);
    if (end - start >= 0.08) {
      setPreviewLoop({ start, end });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (dragStartRef.current === null) return;
    const t = timeFromClientX(e.clientX);
    const start = Math.min(dragStartRef.current, t);
    const end = Math.max(dragStartRef.current, t);
    dragStartRef.current = null;
    setPreviewLoop(null);

    if (end - start < 0.08) {
      onSeek(start);
    } else {
      onSetLoop(start, end);
    }
  };

  return (
    <div className="scrubber-wrap">
      <div className="scrubber-meta">
        <span>
          POS <strong style={{ color: '#f8fafc' }}>{formatTime(currentTime)}</strong> /{' '}
          {formatTime(durationSec)}
        </span>
        <span style={{ color: '#6c7789' }}>
          Click: Seek · Drag: Set Loop · Shift-Click: Clear Loop
        </span>
        {loop.active && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <span style={{ color: '#22d3ee' }}>
              LOOP {formatTime(loop.start)}–{formatTime(loop.end)}
            </span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClearLoop}>
              Clear
            </button>
          </span>
        )}
      </div>
      <div
        ref={boxRef}
        className="scrubber-canvas-box"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragStartRef.current = null;
          setPreviewLoop(null);
        }}
        role="region"
        aria-label="Waveform scrubber and loop selector"
      >
        <canvas ref={canvasRef} width={1120} height={64} />
      </div>
    </div>
  );
};
