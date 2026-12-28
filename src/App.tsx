import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { labPlayer, type ListenMode, type PlayerLoopState } from './audio/player.ts';
import { HelpModal } from './components/HelpModal.tsx';
import { ProcessorRack } from './components/ProcessorRack.tsx';
import { SpectrogramCanvas, type SpectrogramViewMode } from './components/SpectrogramCanvas.tsx';
import { SpectrumSlicePanel } from './components/SpectrumSlicePanel.tsx';
import { TelemetryStrip } from './components/TelemetryStrip.tsx';
import { WaveformScrubber } from './components/WaveformScrubber.tsx';
import { COLORMAP_LABELS, type ColormapName } from './dsp/colormaps.ts';
import { extractAudioFeatures, type AudioForensicFeatures } from './dsp/features.ts';
import {
  ARCHAEOLOGY_PRESETS,
  createNeutralParams,
  runArchaeologyPipeline,
  type ArchaeologyRackParams,
  type PipelineOutput,
} from './dsp/processors.ts';
import { generateForensicReport, generateSpectrogramSvg } from './dsp/report.ts';
import { generateSpecimen, SPECIMEN_CATALOG } from './dsp/specimens.ts';
import { computeSTFT, type STFTResult } from './dsp/stft.ts';
import { encodeWav, type WavBitDepth } from './dsp/wav.ts';
import type { WindowType } from './dsp/windows.ts';

interface ArchiveTrack {
  id: string;
  name: string;
  kind: 'specimen' | 'file';
  specimenId?: string;
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
  hint?: string;
}

function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const len = channels[0].length;
  const mono = new Float32Array(len);
  const inv = 1 / channels.length;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < len; i++) mono[i] += ch[i] * inv;
  }
  return mono;
}

function sanitizeFileSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'audio';
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const INITIAL_SPECIMEN = generateSpecimen('vinyl-formant');
const INITIAL_TRACK: ArchiveTrack = {
  id: `spec-${INITIAL_SPECIMEN.meta.id}`,
  name: INITIAL_SPECIMEN.meta.name,
  kind: 'specimen',
  specimenId: INITIAL_SPECIMEN.meta.id,
  channels: INITIAL_SPECIMEN.channels,
  sampleRate: INITIAL_SPECIMEN.sampleRate,
  durationSec: INITIAL_SPECIMEN.channels[0].length / INITIAL_SPECIMEN.sampleRate,
  hint: INITIAL_SPECIMEN.meta.excavationHint,
};

export default function App() {
  const [archive, setArchive] = useState<ArchiveTrack[]>([INITIAL_TRACK]);
  const [activeTrackId, setActiveTrackId] = useState<string>(INITIAL_TRACK.id);
  const [params, setParams] = useState<ArchaeologyRackParams>(() => createNeutralParams());
  const [activePresetId, setActivePresetId] = useState<string | null>('neutral');

  const [viewMode, setViewMode] = useState<SpectrogramViewMode>('wet');
  const [colormap, setColormap] = useState<ColormapName>('obsidian-amber');
  const [dynamicRangeDb, setDynamicRangeDb] = useState<number>(78);
  const [freqScale, setFreqScale] = useState<'linear' | 'log'>('log');
  const [showCentroid, setShowCentroid] = useState(true);
  const [showRolloff, setShowRolloff] = useState(false);
  const [showFundamental, setShowFundamental] = useState(true);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [cursorTime, setCursorTime] = useState<number | null>(null);
  const [listenMode, setListenMode] = useState<ListenMode>('wet');
  const [volume, setVolume] = useState(0.85);
  const [loop, setLoop] = useState<PlayerLoopState>({ active: false, start: 0, end: 0 });

  const [showArchive, setShowArchive] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const trackSwitchedRef = useRef<string>(INITIAL_TRACK.id);

  const activeTrack = useMemo(
    () => archive.find((t) => t.id === activeTrackId) ?? archive[0],
    [archive, activeTrackId],
  );

  // Compute dry mono + STFT + baseline features once per track or STFT config change
  const dryAnalysis = useMemo<{
    dryMono: Float32Array;
    dryStft: STFTResult;
    dryFeatures: AudioForensicFeatures;
  }>(() => {
    const dryMono = mixToMono(activeTrack.channels);
    const dryStft = computeSTFT(dryMono, {
      fftSize: params.fftSize,
      hopSize: params.hopSize,
      windowType: params.windowType,
      sampleRate: activeTrack.sampleRate,
      centered: true,
    });
    const dryFeatures = extractAudioFeatures(dryMono, activeTrack.sampleRate, dryStft);
    return { dryMono, dryStft, dryFeatures };
  }, [activeTrack, params.fftSize, params.hopSize, params.windowType]);

  // Run DSP pipeline asynchronously in a short debounced frame so knobs stay fluid.
  // Track `trackId` alongside outputs so switching tracks never mixes Track A's wet
  // buffer with Track B's dry buffer.
  const [pipelineState, setPipelineState] = useState<{
    trackId: string;
    output: PipelineOutput;
    wetFeatures: AudioForensicFeatures;
  }>(() => {
    const initialOut = runArchaeologyPipeline(
      INITIAL_TRACK.channels,
      INITIAL_TRACK.sampleRate,
      createNeutralParams(),
    );
    const wetF = extractAudioFeatures(
      initialOut.wetMono,
      INITIAL_TRACK.sampleRate,
      initialOut.wetStft,
    );
    return { trackId: INITIAL_TRACK.id, output: initialOut, wetFeatures: wetF };
  });

  useEffect(() => {
    setIsProcessing(true);
    const targetTrack = activeTrack;
    const timer = window.setTimeout(() => {
      try {
        const output = runArchaeologyPipeline(
          targetTrack.channels,
          targetTrack.sampleRate,
          params,
        );
        const wetFeatures = extractAudioFeatures(
          output.wetMono,
          targetTrack.sampleRate,
          output.wetStft,
        );
        setPipelineState({ trackId: targetTrack.id, output, wetFeatures });
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'DSP pipeline error');
      } finally {
        setIsProcessing(false);
      }
    }, 35);
    return () => window.clearTimeout(timer);
  }, [activeTrack, params]);

  // Sync rendered buffers to Web Audio player ONLY once outputs match activeTrack
  useEffect(() => {
    if (pipelineState.trackId !== activeTrack.id) return;
    const sameTrack = trackSwitchedRef.current === activeTrack.id;
    trackSwitchedRef.current = activeTrack.id;
    try {
      labPlayer.setBuffers(
        activeTrack.channels,
        pipelineState.output.wetChannels,
        pipelineState.output.residualChannels,
        activeTrack.sampleRate,
        sameTrack,
      );
      if (!sameTrack) {
        setCurrentTime(0);
        setLoop({ active: false, start: 0, end: 0 });
      }
    } catch {
      // Browser may defer AudioContext creation until first user gesture
    }
  }, [activeTrack, pipelineState]);

  useEffect(() => {
    labPlayer.setOnEnded(() => {
      setIsPlaying(false);
      setCurrentTime(0);
    });
    return () => {
      labPlayer.setOnEnded(null);
    };
  }, []);

  // Poll playhead ONLY while playing (zero wasted CPU when idle)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      setCurrentTime(labPlayer.getCurrentTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const showToast = useCallback((msg: string) => {
    setStatusNote(msg);
    window.setTimeout(() => {
      setStatusNote((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const handleTogglePlay = useCallback(async () => {
    try {
      // Ensure buffers are loaded if user clicked Play before AudioContext existed
      if (labPlayer.getDuration() === 0) {
        labPlayer.setBuffers(
          activeTrack.channels,
          pipelineState.output.wetChannels,
          pipelineState.output.residualChannels,
          activeTrack.sampleRate,
          false,
        );
      }
      if (isPlaying) {
        labPlayer.pause();
        setIsPlaying(false);
      } else {
        await labPlayer.play();
        setIsPlaying(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start audio playback');
    }
  }, [activeTrack, pipelineState.output, isPlaying]);

  const handleStop = useCallback(() => {
    labPlayer.stop();
    setIsPlaying(false);
    setCurrentTime(loop.active ? loop.start : 0);
  }, [loop]);

  const handleSeek = useCallback((sec: number) => {
    labPlayer.seek(sec);
    setCurrentTime(sec);
  }, []);

  const handleSetLoop = useCallback((start: number, end: number) => {
    const next: PlayerLoopState = { active: true, start, end };
    setLoop(next);
    labPlayer.setLoop(next);
  }, []);

  const handleClearLoop = useCallback(() => {
    const next: PlayerLoopState = { active: false, start: 0, end: 0 };
    setLoop(next);
    labPlayer.setLoop(next);
  }, []);

  const handleListenMode = useCallback((mode: ListenMode) => {
    setListenMode(mode);
    labPlayer.setListenMode(mode);
  }, []);

  const handleVolumeChange = (v: number) => {
    setVolume(v);
    labPlayer.setVolume(v);
  };

  const handleParamsChange = useCallback((next: ArchaeologyRackParams) => {
    setParams(next);
    setActivePresetId(null);
  }, []);

  const handleApplyPreset = useCallback((presetId: string) => {
    const preset = ARCHAEOLOGY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setParams({
      ...preset.params,
      gate: { ...preset.params.gate },
      fossil: { ...preset.params.fossil },
      tape: { ...preset.params.tape },
      freeze: { ...preset.params.freeze, qMaskTable: [...preset.params.freeze.qMaskTable] },
    });
    setActivePresetId(preset.id);
    showToast(`Applied preset: ${preset.name}`);
  }, [showToast]);

  const handleResetAll = useCallback(() => {
    setParams(createNeutralParams());
    setActivePresetId('neutral');
    showToast('Reset DSP rack to neutral unity');
  }, [showToast]);

  const handleSelectSpecimen = (specimenId: string) => {
    const existing = archive.find((t) => t.specimenId === specimenId);
    if (existing) {
      labPlayer.stop();
      setIsPlaying(false);
      setActiveTrackId(existing.id);
      return;
    }
    const gen = generateSpecimen(specimenId);
    const track: ArchiveTrack = {
      id: `spec-${gen.meta.id}`,
      name: gen.meta.name,
      kind: 'specimen',
      specimenId: gen.meta.id,
      channels: gen.channels,
      sampleRate: gen.sampleRate,
      durationSec: gen.channels[0].length / gen.sampleRate,
      hint: gen.meta.excavationHint,
    };
    labPlayer.stop();
    setIsPlaying(false);
    setArchive((prev) => [...prev, track]);
    setActiveTrackId(track.id);
    showToast(`Loaded specimen: ${track.name}`);
  };

  const handleLoadFile = useCallback(async (file: File) => {
    try {
      const decoded = await labPlayer.decodeFile(file);
      const track: ArchiveTrack = {
        id: `file-${crypto.randomUUID()}`,
        name: file.name,
        kind: 'file',
        channels: decoded.channels,
        sampleRate: decoded.sampleRate,
        durationSec: decoded.durationSec,
      };
      labPlayer.stop();
      setIsPlaying(false);
      setArchive((prev) => [track, ...prev]);
      setActiveTrackId(track.id);
      setErrorMsg(null);
      showToast(`Decoded ${file.name} (${decoded.sampleRate} Hz, ${decoded.channels.length}ch)`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Audio decode failed: ${err.message}`
          : 'Failed to decode audio file. Please drop a valid WAV, MP3, OGG, or FLAC.',
      );
    }
  }, [showToast]);

  const handleCaptureNoisePrint = useCallback(
    (startSec: number, endSec: number) => {
      setParams((prev) => ({
        ...prev,
        gate: {
          ...prev.gate,
          enabled: true,
          useCustomNoisePrint: true,
          noiseStartSec: Number(startSec.toFixed(3)),
          noiseEndSec: Number(endSec.toFixed(3)),
        },
      }));
      setActivePresetId(null);
      showToast(`Captured noise print: ${startSec.toFixed(2)}s – ${endSec.toFixed(2)}s`);
    },
    [showToast],
  );

  // Global keyboard shortcuts (ignore when typing in inputs/selects)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        setShowHelp(false);
        setShowArchive(false);
      } else if (e.code === 'Space') {
        e.preventDefault();
        void handleTogglePlay();
      } else if (e.key === '1') {
        handleListenMode('dry');
      } else if (e.key === '2') {
        handleListenMode('wet');
      } else if (e.key === '3') {
        handleListenMode('residual');
      } else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey) {
        handleResetAll();
      } else if (e.key === '?') {
        setShowHelp((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleListenMode, handleResetAll]);

  // Exports
  const handleExportWav = (bitDepth: WavBitDepth, target: 'wet' | 'residual') => {
    const channels =
      target === 'wet' ? pipelineState.output.wetChannels : pipelineState.output.residualChannels;
    const buf = encodeWav(channels, activeTrack.sampleRate, bitDepth, bitDepth === 16);
    const slug = sanitizeFileSlug(activeTrack.name);
    downloadBlob(
      new Blob([buf], { type: 'audio/wav' }),
      `${slug}-${target}-${bitDepth}bit.wav`,
    );
    showToast(`Exported ${target.toUpperCase()} ${bitDepth}-bit PCM WAV`);
  };

  const handleExportSvg = () => {
    const stft = viewMode === 'dry' ? dryAnalysis.dryStft : pipelineState.output.wetStft;
    const features = viewMode === 'dry' ? dryAnalysis.dryFeatures : pipelineState.wetFeatures;
    const svg = generateSpectrogramSvg(stft, features, {
      title: `${activeTrack.name} (${viewMode === 'dry' ? 'DRY' : 'WET'})`,
      colormap,
      dynamicRangeDb,
      freqScale,
      showCentroid,
    });
    downloadBlob(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
      `${sanitizeFileSlug(activeTrack.name)}-spectrogram.svg`,
    );
    showToast('Exported standalone SVG spectrogram snapshot');
  };

  const handleExportJson = () => {
    const report = generateForensicReport({
      sourceName: activeTrack.name,
      sourceKind: activeTrack.kind,
      channels: activeTrack.channels.length,
      dryMono: pipelineState.output.dryMono,
      params,
      stft: pipelineState.output.wetStft,
      stages: pipelineState.output.stages,
      dryFeatures: dryAnalysis.dryFeatures,
      wetFeatures: pipelineState.wetFeatures,
    });
    downloadBlob(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' }),
      `${sanitizeFileSlug(activeTrack.name)}-forensic-report.json`,
    );
    showToast('Exported forensic JSON telemetry report');
  };

  const handleRemoveTrack = (id: string) => {
    if (archive.length <= 1) return;
    const next = archive.filter((t) => t.id !== id);
    setArchive(next);
    if (activeTrackId === id) {
      labPlayer.stop();
      setIsPlaying(false);
      setActiveTrackId(next[0].id);
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };
  const onDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setIsDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleLoadFile(file);
  };

  const inspectTimeSec = cursorTime ?? currentTime;
  const nyquistHz = activeTrack.sampleRate * 0.5;
  const freqResHz = activeTrack.sampleRate / params.fftSize;

  return (
    <div
      className="lab-shell"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {isDragging && (
        <div className="drop-overlay">
          <div>
            <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: '#22d3ee' }}>
              DROP AUDIO TO EXCAVATE
            </div>
            <div className="mono" style={{ fontSize: 12, color: '#9aa6b8', marginTop: 6 }}>
              WAV · MP3 · OGG · FLAC · M4A (100% local decoding)
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="lab-header">
        <div className="brand-group">
          <svg className="brand-logo" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <rect width="40" height="40" rx="9" fill="#10141d" stroke="#2d3648" />
            <rect x="6" y="24" width="4" height="10" rx="1" fill="#22d3ee" />
            <rect x="12" y="16" width="4" height="18" rx="1" fill="#10b981" />
            <rect x="18" y="8" width="4" height="26" rx="1" fill="#f59e0b" />
            <rect x="24" y="14" width="4" height="20" rx="1" fill="#fbbf24" />
            <rect x="30" y="20" width="4" height="14" rx="1" fill="#e879f9" />
          </svg>
          <div>
            <div className="brand-title">Spectral Archeology</div>
            <div className="brand-subtitle">STFT Forensics &amp; Resynthesis Lab</div>
          </div>
        </div>

        <div className="header-badges">
          <span className="status-pill" title="Active decoded sample rate">
            <span className="led" />
            {activeTrack.sampleRate} Hz
          </span>
          <span className="status-pill">
            {activeTrack.channels.length}ch · {activeTrack.durationSec.toFixed(2)}s
          </span>
          <span className="status-pill">
            Δf {freqResHz.toFixed(1)} Hz
          </span>
          <span className="status-pill" title="Total offline DSP pipeline render time">
            <span className={`led ${isProcessing ? 'amber' : ''}`} />
            {pipelineState.output.totalDurationMs.toFixed(0)} ms
          </span>
        </div>

        <div className="header-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleLoadFile(f);
              e.target.value = '';
            }}
          />
          <button type="button" className="btn btn-cyan" onClick={() => fileInputRef.current?.click()}>
            + Import Audio
          </button>
          <button type="button" className="btn" onClick={() => setShowArchive(true)}>
            Archive ({archive.length})
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setShowHelp(true)}>
            Lab Guide (?)
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="lab-main">
        {/* Specimen Selector */}
        <section className="specimen-bar" aria-label="Built-in excavation specimens">
          <div className="specimen-pills">
            <span className="section-label" style={{ marginRight: 6 }}>
              Specimens
            </span>
            {SPECIMEN_CATALOG.map((spec) => (
              <button
                key={spec.id}
                type="button"
                className={`btn btn-sm ${activeTrack.specimenId === spec.id ? 'btn-active-tab' : 'btn-ghost'}`}
                onClick={() => handleSelectSpecimen(spec.id)}
                title={spec.description}
              >
                {spec.shortLabel}
              </button>
            ))}
          </div>
          <div className="mono" style={{ fontSize: 11, color: '#9aa6b8' }}>
            ACTIVE: <strong style={{ color: '#f8fafc' }}>{activeTrack.name}</strong>
          </div>
        </section>

        {(activeTrack.hint || statusNote) && (
          <div className="hint-banner">
            <span>{statusNote ?? activeTrack.hint}</span>
            <span className="mono" style={{ fontSize: 10, color: '#fde68a' }}>
              100% OFFLINE · ZERO API KEYS
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="error-banner" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setErrorMsg(null)}>
              Dismiss
            </button>
          </div>
        )}

        {/* Spectrogram + Instantaneous FFT Slice */}
        <div className="visual-grid">
          <section className="rack-card">
            <div className="rack-toolbar">
              <div className="toolbar-group">
                <div className="segmented" role="group" aria-label="Spectrogram compare mode">
                  {(['dry', 'split', 'wet'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={viewMode === m ? 'active' : ''}
                      onClick={() => setViewMode(m)}
                    >
                      {m.toUpperCase()}
                    </button>
                  ))}
                </div>

                <select
                  className="studio-select"
                  value={colormap}
                  aria-label="Spectrogram colormap"
                  onChange={(e) => setColormap(e.target.value as ColormapName)}
                >
                  {(Object.keys(COLORMAP_LABELS) as ColormapName[]).map((key) => (
                    <option key={key} value={key}>
                      {COLORMAP_LABELS[key]}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className={`btn btn-sm ${freqScale === 'log' ? 'btn-active-cyan' : 'btn-ghost'}`}
                  onClick={() => setFreqScale((s) => (s === 'log' ? 'linear' : 'log'))}
                >
                  {freqScale === 'log' ? 'LOG Hz' : 'LIN Hz'}
                </button>
              </div>

              <div className="toolbar-group">
                <label className="volume-control">
                  <span>Range</span>
                  <input
                    type="range"
                    min={45}
                    max={105}
                    step={5}
                    value={dynamicRangeDb}
                    aria-label="Spectrogram dynamic range in dB"
                    className="studio-range"
                    style={{ width: 68 }}
                    onChange={(e) => setDynamicRangeDb(Number(e.target.value))}
                  />
                  <span>{dynamicRangeDb}dB</span>
                </label>

                <select
                  className="studio-select"
                  aria-label="FFT size"
                  value={params.fftSize}
                  onChange={(e) => {
                    const nextFft = Number(e.target.value);
                    handleParamsChange({ ...params, fftSize: nextFft, hopSize: nextFft >> 2 });
                  }}
                >
                  <option value={512}>FFT 512</option>
                  <option value={1024}>FFT 1024</option>
                  <option value={2048}>FFT 2048</option>
                </select>

                <select
                  className="studio-select"
                  aria-label="Window function"
                  value={params.windowType}
                  onChange={(e) =>
                    handleParamsChange({ ...params, windowType: e.target.value as WindowType })
                  }
                >
                  <option value="hann">Hann</option>
                  <option value="hamming">Hamming</option>
                  <option value="blackman">Blackman</option>
                </select>

                <button
                  type="button"
                  className={`btn btn-sm ${showCentroid ? 'btn-cyan' : 'btn-ghost'}`}
                  onClick={() => setShowCentroid((v) => !v)}
                >
                  Centroid
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${showRolloff ? 'btn-amber' : 'btn-ghost'}`}
                  onClick={() => setShowRolloff((v) => !v)}
                >
                  Rolloff
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${showFundamental ? 'btn-emerald' : 'btn-ghost'}`}
                  onClick={() => setShowFundamental((v) => !v)}
                >
                  f0
                </button>
              </div>
            </div>

            <SpectrogramCanvas
              dryStft={dryAnalysis.dryStft}
              wetStft={pipelineState.output.wetStft}
              dryFeatures={dryAnalysis.dryFeatures}
              wetFeatures={pipelineState.wetFeatures}
              viewMode={viewMode}
              colormap={colormap}
              dynamicRangeDb={dynamicRangeDb}
              freqScale={freqScale}
              showCentroid={showCentroid}
              showRolloff={showRolloff}
              showFundamental={showFundamental}
              currentTime={currentTime}
              durationSec={activeTrack.durationSec}
              noiseRegion={{
                active: params.gate.useCustomNoisePrint,
                start: params.gate.noiseStartSec,
                end: params.gate.noiseEndSec,
              }}
              freezeAnchorNorm={params.freeze.enabled ? params.freeze.anchorNorm : null}
              onSeek={handleSeek}
              onCursorTimeChange={setCursorTime}
              onCaptureNoisePrint={handleCaptureNoisePrint}
            />

            <WaveformScrubber
              dryMono={pipelineState.output.dryMono}
              wetMono={pipelineState.output.wetMono}
              durationSec={activeTrack.durationSec}
              currentTime={currentTime}
              loop={loop}
              onSeek={handleSeek}
              onSetLoop={handleSetLoop}
              onClearLoop={handleClearLoop}
            />
          </section>

          <SpectrumSlicePanel
            dryStft={dryAnalysis.dryStft}
            wetStft={pipelineState.output.wetStft}
            noiseProfileBins={pipelineState.output.noiseProfileBins}
            params={params}
            inspectTimeSec={inspectTimeSec}
            durationSec={activeTrack.durationSec}
            dynamicRangeDb={dynamicRangeDb}
            freqScale={freqScale}
          />
        </div>

        {/* Transport & Live A/B/R Crossfade Bar */}
        <section className="transport-bar" aria-label="Transport and A/B/R comparison">
          <div className="transport-group">
            <button type="button" className="btn btn-amber transport-play" onClick={() => void handleTogglePlay()}>
              {isPlaying ? '⏸ Pause' : '▶ Play'}
            </button>
            <button type="button" className="btn" onClick={handleStop}>
              ■ Stop
            </button>
            <div className="abr-switch" role="group" aria-label="Dry / Wet / Residual Monitor Bus">
              <button
                type="button"
                className={listenMode === 'dry' ? 'active-dry' : ''}
                onClick={() => handleListenMode('dry')}
                title="Audition original unprocessed Dry signal (Key: 1)"
              >
                DRY (1)
              </button>
              <button
                type="button"
                className={listenMode === 'wet' ? 'active-wet' : ''}
                onClick={() => handleListenMode('wet')}
                title="Audition processed Wet signal (Key: 2)"
              >
                WET (2)
              </button>
              <button
                type="button"
                className={listenMode === 'residual' ? 'active-residual' : ''}
                onClick={() => handleListenMode('residual')}
                title="Solo exact Dry − Wet removed artifacts (Key: 3)"
              >
                RESIDUAL (3)
              </button>
            </div>
          </div>

          <div className="transport-group">
            <span className="mono" style={{ fontSize: 11, color: '#9aa6b8' }}>
              Peak {(pipelineState.output.peakWet * 100).toFixed(0)}% ·{' '}
              {pipelineState.output.clippedSamples > 0
                ? `${pipelineState.output.clippedSamples} clipped`
                : '0 clips'}
              {params.loudnessMatch && ` · RMS×${pipelineState.output.rmsMatchGain.toFixed(2)}`}
            </span>
            <label className="volume-control">
              <span>OUT</span>
              <input
                type="range"
                min={0}
                max={1.25}
                step={0.01}
                value={volume}
                aria-label="Master output volume"
                className="studio-range"
                style={{ width: 96 }}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
              />
              <span>{Math.round(volume * 100)}%</span>
            </label>
          </div>
        </section>

        {/* Scientific Telemetry Readouts */}
        <TelemetryStrip dry={dryAnalysis.dryFeatures} wet={pipelineState.wetFeatures} />

        {/* Non-Destructive DSP Rack */}
        <ProcessorRack
          params={params}
          activePresetId={activePresetId}
          stages={pipelineState.output.stages}
          estimatedF0={dryAnalysis.dryFeatures.fundamentalHz}
          nyquistHz={nyquistHz}
          durationSec={activeTrack.durationSec}
          isProcessing={isProcessing}
          onChange={handleParamsChange}
          onApplyPreset={handleApplyPreset}
          onResetAll={handleResetAll}
        />

        {/* Export Bar */}
        <section className="export-bar" aria-label="Export lab artifacts">
          <div>
            <div className="section-label">Export Forensic Artifacts</div>
            <div className="mono" style={{ fontSize: 11, color: '#6c7789', marginTop: 3 }}>
              All renders generated client-side with zero uploads or external encoders.
            </div>
          </div>
          <div className="export-actions">
            <button type="button" className="btn btn-amber" onClick={() => handleExportWav(16, 'wet')}>
              WAV 16-bit (Wet)
            </button>
            <button type="button" className="btn btn-amber" onClick={() => handleExportWav(24, 'wet')}>
              WAV 24-bit (Wet)
            </button>
            <button type="button" className="btn btn-magenta" onClick={() => handleExportWav(16, 'residual')}>
              WAV Residual
            </button>
            <button type="button" className="btn btn-cyan" onClick={handleExportSvg}>
              SVG Spectrogram
            </button>
            <button type="button" className="btn btn-emerald" onClick={handleExportJson}>
              JSON Report
            </button>
          </div>
        </section>
      </main>

      <footer className="lab-footer">
        Spectral Archeology v2.0 · MIT License · Crafted by{' '}
        <a href="https://github.com/ablevens76" target="_blank" rel="noreferrer">
          Aaron Blevens (ablevens76)
        </a>{' '}
        · Pure TypeScript STFT DSP · 100% Offline
      </footer>

      {/* Archive Drawer */}
      {showArchive && (
        <div className="drawer-backdrop" onClick={() => setShowArchive(false)}>
          <aside className="drawer-panel" onClick={(e) => e.stopPropagation()} aria-label="Tape Archive">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="section-label">Tape Archive ({archive.length})</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowArchive(false)}>
                Close
              </button>
            </div>
            {archive.map((track) => (
              <div
                key={track.id}
                className={`track-item ${track.id === activeTrack.id ? 'active' : ''}`}
                onClick={() => {
                  labPlayer.stop();
                  setIsPlaying(false);
                  setActiveTrackId(track.id);
                  setShowArchive(false);
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="mono" style={{ fontSize: 12, color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {track.name}
                  </div>
                  <div className="mono" style={{ fontSize: 10, color: '#6c7789' }}>
                    {track.kind.toUpperCase()} · {track.sampleRate} Hz · {track.durationSec.toFixed(2)}s
                  </div>
                </div>
                {archive.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveTrack(track.id);
                    }}
                  >
                    Eject
                  </button>
                )}
              </div>
            ))}
            <button type="button" className="btn btn-cyan" onClick={() => fileInputRef.current?.click()}>
              + Import Audio File
            </button>
          </aside>
        </div>
      )}

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
}
