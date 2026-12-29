import React from 'react';
import {
  ARCHAEOLOGY_PRESETS,
  DEFAULT_Q_MASK,
  type ArchaeologyRackParams,
  type PipelineStageMetric,
} from '../dsp/processors.ts';
import { Knob } from './Knob.tsx';

interface ProcessorRackProps {
  params: ArchaeologyRackParams;
  activePresetId: string | null;
  stages: PipelineStageMetric[];
  estimatedF0: number;
  nyquistHz: number;
  durationSec: number;
  isProcessing: boolean;
  onChange: (next: ArchaeologyRackParams) => void;
  onApplyPreset: (presetId: string) => void;
  onResetAll: () => void;
}

const QMASK_PRESETS: Record<string, number[]> = {
  FLAT: [...DEFAULT_Q_MASK],
  VOCAL: [0.25, 0.55, 1.0, 1.0, 0.95, 0.7, 0.35, 0.15],
  SUBS: [1.0, 0.95, 0.7, 0.4, 0.25, 0.15, 0.08, 0.05],
  AIR: [0.05, 0.1, 0.2, 0.4, 0.65, 0.9, 1.0, 1.0],
  HOLLOW: [0.9, 0.7, 0.15, 0.05, 0.05, 0.2, 0.75, 0.95],
};

export const ProcessorRack: React.FC<ProcessorRackProps> = ({
  params,
  activePresetId,
  stages,
  estimatedF0,
  nyquistHz,
  durationSec,
  isProcessing,
  onChange,
  onApplyPreset,
  onResetAll,
}) => {
  const stageMs = (id: string) => stages.find((s) => s.id === id)?.durationMs ?? 0;

  const updateGate = (patch: Partial<ArchaeologyRackParams['gate']>) =>
    onChange({ ...params, gate: { ...params.gate, ...patch } });
  const updateFossil = (patch: Partial<ArchaeologyRackParams['fossil']>) => {
    const merged = { ...params.fossil, ...patch };
    const safeLow = Math.max(20, Math.min(nyquistHz - 40, merged.lowCutHz));
    const safeHigh = Math.max(safeLow + 20, Math.min(nyquistHz, merged.highCutHz));
    onChange({ ...params, fossil: { ...merged, lowCutHz: safeLow, highCutHz: safeHigh } });
  };
  const updateTape = (patch: Partial<ArchaeologyRackParams['tape']>) =>
    onChange({ ...params, tape: { ...params.tape, ...patch } });
  const updateFreeze = (patch: Partial<ArchaeologyRackParams['freeze']>) =>
    onChange({ ...params, freeze: { ...params.freeze, ...patch } });

  const handleQMaskBar = (idx: number, e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = 1 - Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const nextTable = [...params.freeze.qMaskTable];
    nextTable[idx] = Number(frac.toFixed(2));
    updateFreeze({ qMaskEnabled: true, qMaskTable: nextTable });
  };

  return (
    <section className="rack-card" aria-label="Archaeology and Mangler DSP Rack">
      {/* Presets Strip */}
      <div className="presets-bar">
        <span className="section-label" style={{ marginRight: 4 }}>
          Presets
        </span>
        {ARCHAEOLOGY_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset-chip ${activePresetId === preset.id ? 'active' : ''}`}
            title={preset.description}
            onClick={() => onApplyPreset(preset.id)}
          >
            {preset.name}
          </button>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
          <label className="volume-control" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={params.loudnessMatch}
              onChange={(e) => onChange({ ...params, loudnessMatch: e.target.checked })}
            />
            A/B RMS Match
          </label>
          <label className="volume-control" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={params.softLimit}
              onChange={(e) => onChange({ ...params, softLimit: e.target.checked })}
            />
            Soft Limiter
          </label>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onResetAll}>
            Reset Rack
          </button>
          {isProcessing && (
            <span className="mono" style={{ fontSize: 10, color: '#f59e0b' }}>
              RENDERING…
            </span>
          )}
        </div>
      </div>

      {/* 4 DSP Rack Modules */}
      <div className="modules-grid">
        {/* MODULE 1: Spectral Gate */}
        <article className={`dsp-module ${params.gate.enabled ? 'enabled-cyan' : ''}`}>
          <span className="screw tl" />
          <span className="screw tr" />
          <span className="screw bl" />
          <span className="screw br" />

          <div className="module-header">
            <div>
              <div className="module-title" style={{ color: '#22d3ee' }}>
                01 · Spectral Gate
              </div>
              <div className="module-sub">
                STFT Floor Excavation · {stageMs('gate').toFixed(1)} ms
              </div>
            </div>
            <button
              type="button"
              className={`bypass-btn ${params.gate.enabled ? 'on' : ''}`}
              aria-pressed={params.gate.enabled}
              onClick={() => updateGate({ enabled: !params.gate.enabled })}
            >
              <span className={`led ${params.gate.enabled ? '' : 'off'}`} />
              {params.gate.enabled ? 'ON' : 'BYP'}
            </button>
          </div>

          <div className="knobs-grid">
            <Knob
              label="Threshold"
              value={params.gate.thresholdDb}
              min={-6}
              max={30}
              step={0.5}
              defaultValue={8}
              unit=" dB"
              color="#22d3ee"
              onChange={(v) => updateGate({ thresholdDb: v, enabled: true })}
            />
            <Knob
              label="Reduction"
              value={params.gate.reductionDb}
              min={0}
              max={48}
              step={1}
              defaultValue={24}
              unit=" dB"
              color="#22d3ee"
              onChange={(v) => updateGate({ reductionDb: v, enabled: true })}
            />
            <Knob
              label="Soft Knee"
              value={params.gate.kneeDb}
              min={1}
              max={20}
              step={0.5}
              defaultValue={6}
              unit=" dB"
              color="#22d3ee"
              onChange={(v) => updateGate({ kneeDb: v, enabled: true })}
            />
            <Knob
              label="Smoothing"
              value={params.gate.smoothing}
              min={0}
              max={0.92}
              step={0.02}
              defaultValue={0.65}
              color="#22d3ee"
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateGate({ smoothing: v, enabled: true })}
            />
          </div>

          <div className="module-row">
            <span className="section-label">Noise Print</span>
            <div className="segmented">
              <button
                type="button"
                className={!params.gate.useCustomNoisePrint ? 'active' : ''}
                onClick={() => updateGate({ useCustomNoisePrint: false })}
              >
                Auto P20
              </button>
              <button
                type="button"
                className={params.gate.useCustomNoisePrint ? 'active' : ''}
                onClick={() => updateGate({ useCustomNoisePrint: true, enabled: true })}
              >
                Region
              </button>
            </div>
          </div>
          <div className="mono" style={{ fontSize: 10, color: '#6c7789' }}>
            {params.gate.useCustomNoisePrint
              ? `Captured: ${params.gate.noiseStartSec.toFixed(2)}s – ${params.gate.noiseEndSec.toFixed(2)}s (drag on spectrogram to update)`
              : 'Auto-profiling 20th-percentile magnitude per FFT bin across clip.'}
          </div>
        </article>

        {/* MODULE 2: Fossil Filter & Harmonic Isolator */}
        <article className={`dsp-module ${params.fossil.enabled ? 'enabled-emerald' : ''}`}>
          <span className="screw tl" />
          <span className="screw tr" />
          <span className="screw bl" />
          <span className="screw br" />

          <div className="module-header">
            <div>
              <div className="module-title" style={{ color: '#10b981' }}>
                02 · Fossil Filter
              </div>
              <div className="module-sub">
                Bandpass · Hum Notch · Harmonics · {stageMs('fossil').toFixed(1)} ms
              </div>
            </div>
            <button
              type="button"
              className={`bypass-btn ${params.fossil.enabled ? 'on' : ''}`}
              aria-pressed={params.fossil.enabled}
              onClick={() => updateFossil({ enabled: !params.fossil.enabled })}
            >
              <span className={`led ${params.fossil.enabled ? '' : 'off'}`} />
              {params.fossil.enabled ? 'ON' : 'BYP'}
            </button>
          </div>

          <div className="knobs-grid">
            <Knob
              label="Low Cut"
              value={params.fossil.lowCutHz}
              min={20}
              max={Math.min(4000, Math.round(nyquistHz * 0.45))}
              step={10}
              defaultValue={40}
              unit=" Hz"
              color="#10b981"
              onChange={(v) => updateFossil({ lowCutHz: v, enabled: true })}
            />
            <Knob
              label="High Cut"
              value={Math.min(params.fossil.highCutHz, Math.round(nyquistHz))}
              min={400}
              max={Math.round(nyquistHz)}
              step={50}
              defaultValue={Math.round(nyquistHz)}
              unit=" Hz"
              color="#10b981"
              format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)} Hz`)}
              onChange={(v) => updateFossil({ highCutHz: v, enabled: true })}
            />
          </div>

          <div className="module-row">
            <span className="section-label">Mains Hum Notch</span>
            <div className="segmented">
              {(['off', '50', '60'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={params.fossil.humNotchMode === mode ? 'active' : ''}
                  onClick={() =>
                    updateFossil({
                      humNotchMode: mode,
                      enabled: mode !== 'off' ? true : params.fossil.enabled,
                    })
                  }
                >
                  {mode === 'off' ? 'OFF' : `${mode} Hz`}
                </button>
              ))}
            </div>
          </div>

          <div className="module-row" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: 8 }}>
            <label className="volume-control" style={{ cursor: 'pointer', color: '#a7f3d0' }}>
              <input
                type="checkbox"
                checked={params.fossil.harmonicIsolatorEnabled}
                onChange={(e) =>
                  updateFossil({
                    harmonicIsolatorEnabled: e.target.checked,
                    enabled: e.target.checked ? true : params.fossil.enabled,
                  })
                }
              />
              Harmonic Comb
            </label>
            {estimatedF0 >= 55 && (
              <button
                type="button"
                className="btn btn-sm btn-emerald"
                onClick={() =>
                  updateFossil({
                    fundamentalHz: Math.round(estimatedF0),
                    harmonicIsolatorEnabled: true,
                    enabled: true,
                  })
                }
                title="Lock harmonic comb to detected fundamental frequency"
              >
                Lock {Math.round(estimatedF0)} Hz
              </button>
            )}
          </div>

          <div className="knobs-grid">
            <Knob
              label="Comb f0"
              value={params.fossil.fundamentalHz}
              min={50}
              max={880}
              step={1}
              defaultValue={220}
              unit=" Hz"
              color="#10b981"
              size={44}
              onChange={(v) =>
                updateFossil({ fundamentalHz: v, harmonicIsolatorEnabled: true, enabled: true })
              }
            />
            <Knob
              label="Harmonic BW"
              value={params.fossil.harmonicBandwidthHz}
              min={6}
              max={90}
              step={1}
              defaultValue={28}
              unit=" Hz"
              color="#10b981"
              size={44}
              onChange={(v) =>
                updateFossil({ harmonicBandwidthHz: v, harmonicIsolatorEnabled: true, enabled: true })
              }
            />
          </div>

          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => updateFossil({ harmonicReject: !params.fossil.harmonicReject })}
          >
            Mode: {params.fossil.harmonicReject ? 'Reject Harmonics (Leave Noise)' : 'Keep Harmonics'}
          </button>
        </article>

        {/* MODULE 3: Vinyl / Tape Degradation & Time-Warp */}
        <article className={`dsp-module ${params.tape.enabled ? 'enabled-amber' : ''}`}>
          <span className="screw tl" />
          <span className="screw tr" />
          <span className="screw bl" />
          <span className="screw br" />

          <div className="module-header">
            <div>
              <div className="module-title" style={{ color: '#f59e0b' }}>
                03 · Tape / Vinyl
              </div>
              <div className="module-sub">
                Hermite Warp · Crush · Seeded Noise · {stageMs('tape').toFixed(1)} ms
              </div>
            </div>
            <button
              type="button"
              className={`bypass-btn ${params.tape.enabled ? 'on' : ''}`}
              aria-pressed={params.tape.enabled}
              onClick={() => updateTape({ enabled: !params.tape.enabled })}
            >
              <span className={`led ${params.tape.enabled ? '' : 'off'}`} />
              {params.tape.enabled ? 'ON' : 'BYP'}
            </button>
          </div>

          <div className="knobs-grid cols-3">
            <Knob
              label="Wow"
              value={params.tape.wowDepth}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0}
              color="#f59e0b"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateTape({ wowDepth: v, enabled: true })}
            />
            <Knob
              label="Flutter"
              value={params.tape.flutterDepth}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0}
              color="#f59e0b"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateTape({ flutterDepth: v, enabled: true })}
            />
            <Knob
              label="Drive"
              value={params.tape.saturation}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0}
              color="#f59e0b"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateTape({ saturation: v, enabled: true })}
            />
            <Knob
              label="Bit Depth"
              value={params.tape.bitDepth}
              min={2}
              max={24}
              step={1}
              defaultValue={24}
              unit="b"
              color="#f59e0b"
              size={44}
              onChange={(v) => updateTape({ bitDepth: v, enabled: true })}
            />
            <Knob
              label="Decimate"
              value={params.tape.decimateFactor}
              min={1}
              max={24}
              step={1}
              defaultValue={1}
              unit="×"
              color="#f59e0b"
              size={44}
              onChange={(v) => updateTape({ decimateFactor: v, enabled: true })}
            />
            <Knob
              label="Crackle"
              value={params.tape.crackle}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0}
              color="#f59e0b"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateTape({ crackle: v, enabled: true })}
            />
          </div>

          <div className="module-row">
            <label className="volume-control" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={params.tape.dither}
                onChange={(e) => updateTape({ dither: e.target.checked, enabled: true })}
              />
              TPDF Dither
            </label>
            <div className="volume-control">
              <span>Hiss</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={params.tape.hiss}
                aria-label="Tape hiss amount"
                className="studio-range"
                style={{ width: 84 }}
                onChange={(e) => updateTape({ hiss: Number(e.target.value), enabled: true })}
              />
              <span>{Math.round(params.tape.hiss * 100)}%</span>
            </div>
          </div>
          <div className="module-row">
            <span className="mono" style={{ fontSize: 10, color: '#6c7789' }}>
              Seed #{params.tape.seed} (reproducible)
            </span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => updateTape({ seed: ((params.tape.seed * 1664525 + 1013904223) >>> 0) % 99999 })}
            >
              Re-Seed
            </button>
          </div>
        </article>

        {/* MODULE 4: Spectral Freeze & 8-Band Q-Mask */}
        <article
          className={`dsp-module ${params.freeze.enabled || params.freeze.qMaskEnabled ? 'enabled-magenta' : ''}`}
        >
          <span className="screw tl" />
          <span className="screw tr" />
          <span className="screw bl" />
          <span className="screw br" />

          <div className="module-header">
            <div>
              <div className="module-title" style={{ color: '#e879f9' }}>
                04 · Freeze &amp; Q-Mask
              </div>
              <div className="module-sub">
                Phase Smear · 8-Band STFT Mask · {stageMs('freeze').toFixed(1)} ms
              </div>
            </div>
            <button
              type="button"
              className={`bypass-btn ${params.freeze.enabled ? 'on' : ''}`}
              aria-pressed={params.freeze.enabled}
              onClick={() => updateFreeze({ enabled: !params.freeze.enabled })}
            >
              <span className={`led ${params.freeze.enabled ? '' : 'off'}`} />
              {params.freeze.enabled ? 'FRZ' : 'BYP'}
            </button>
          </div>

          <div className="knobs-grid">
            <Knob
              label="Anchor"
              value={params.freeze.anchorNorm}
              min={0}
              max={1}
              step={0.01}
              defaultValue={0.35}
              color="#e879f9"
              size={44}
              format={(v) => `${(v * durationSec).toFixed(2)}s`}
              onChange={(v) => updateFreeze({ anchorNorm: v, enabled: true })}
            />
            <Knob
              label="Freeze Mix"
              value={params.freeze.mix}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0.65}
              color="#e879f9"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateFreeze({ mix: v, enabled: true })}
            />
            <Knob
              label="Phase Smear"
              value={params.freeze.phaseSmear}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0.45}
              color="#e879f9"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateFreeze({ phaseSmear: v, enabled: true })}
            />
            <Knob
              label="Drift"
              value={params.freeze.shimmer}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0.15}
              color="#e879f9"
              size={44}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateFreeze({ shimmer: v, enabled: true })}
            />
          </div>

          <div className="qmask-box">
            <div className="module-row" style={{ marginBottom: 6 }}>
              <label className="volume-control" style={{ cursor: 'pointer', color: '#fde68a' }}>
                <input
                  type="checkbox"
                  checked={params.freeze.qMaskEnabled}
                  onChange={(e) => updateFreeze({ qMaskEnabled: e.target.checked })}
                />
                8-Band Q-Mask
              </label>
              <div style={{ display: 'flex', gap: 4 }}>
                {Object.entries(QMASK_PRESETS).map(([name, table]) => (
                  <button
                    key={name}
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ padding: '2px 5px', fontSize: 9 }}
                    onClick={() => updateFreeze({ qMaskEnabled: true, qMaskTable: [...table] })}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
            <div className="qmask-bars" aria-label="8-band log-spaced STFT gain mask painter">
              {params.freeze.qMaskTable.map((val, idx) => (
                <div
                  key={idx}
                  role="slider"
                  tabIndex={0}
                  aria-label={`Q-Mask band ${idx + 1}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(val * 100)}
                  className="qmask-col"
                  title={`Band ${idx + 1}: ${Math.round(val * 100)}% (click/drag vertically or use arrow keys)`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    handleQMaskBar(idx, e);
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons === 1) handleQMaskBar(idx, e);
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      const delta = e.key === 'ArrowUp' ? 0.05 : -0.05;
                      const nextTable = [...params.freeze.qMaskTable];
                      nextTable[idx] = Number(Math.max(0, Math.min(1, val + delta)).toFixed(2));
                      updateFreeze({ qMaskEnabled: true, qMaskTable: nextTable });
                    }
                  }}
                >
                  <div className="qmask-fill" style={{ height: `${Math.round(val * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="qmask-labels">
              <span>SUB</span>
              <span>LOW-MID</span>
              <span>PRESENCE</span>
              <span>AIR</span>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
};
