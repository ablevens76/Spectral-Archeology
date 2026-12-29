import React from 'react';
import { hzToNoteLabel, type AudioForensicFeatures } from '../dsp/features.ts';

interface TelemetryStripProps {
  dry: AudioForensicFeatures;
  wet: AudioForensicFeatures;
}

interface MetricCardProps {
  label: string;
  value: string;
  dryText: string;
  deltaText?: string;
  deltaTone?: 'pos' | 'neg' | 'neutral';
  title?: string;
}

const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  dryText,
  deltaText,
  deltaTone = 'neutral',
  title,
}) => (
  <div className="metric-card" title={title}>
    <span className="metric-label">{label}</span>
    <span className="metric-value">{value}</span>
    <span className="metric-sub">
      <span>Dry: {dryText}</span>
      {deltaText && (
        <span className={deltaTone === 'pos' ? 'delta-pos' : deltaTone === 'neg' ? 'delta-neg' : undefined}>
          {deltaText}
        </span>
      )}
    </span>
  </div>
);

export const TelemetryStrip: React.FC<TelemetryStripProps> = ({ dry, wet }) => {
  const fmtSigned = (v: number, digits = 1, unit = '') =>
    `${v >= 0 ? '+' : ''}${v.toFixed(digits)}${unit}`;

  const centroidDelta = wet.spectralCentroidHz - dry.spectralCentroidHz;
  const rolloffDelta = wet.spectralRolloffHz - dry.spectralRolloffHz;
  const flatDelta = wet.spectralFlatness - dry.spectralFlatness;
  const snrDelta = wet.estimatedSnrDb - dry.estimatedSnrDb;
  const rmsDelta = wet.rmsDb - dry.rmsDb;
  const crestDelta = wet.crestFactorDb - dry.crestFactorDb;

  const pitchText =
    wet.fundamentalHz > 0
      ? `${wet.fundamentalHz.toFixed(1)} Hz`
      : 'Unpitched';
  const pitchNote =
    wet.fundamentalHz > 0
      ? `${hzToNoteLabel(wet.fundamentalHz)} (${Math.round(wet.fundamentalConfidence * 100)}%)`
      : 'Low periodicity';

  return (
    <section className="telemetry-grid" aria-label="Spectral Forensic Telemetry">
      <MetricCard
        label="Spectral Centroid"
        value={`${Math.round(wet.spectralCentroidHz)} Hz`}
        dryText={`${Math.round(dry.spectralCentroidHz)} Hz`}
        deltaText={Math.abs(centroidDelta) >= 1 ? fmtSigned(centroidDelta, 0, ' Hz') : '0 Hz'}
        deltaTone={Math.abs(centroidDelta) < 20 ? 'neutral' : 'neg'}
        title="Magnitude-weighted center of mass of the spectrum (perceived brightness)."
      />
      <MetricCard
        label="Rolloff (85%)"
        value={`${Math.round(wet.spectralRolloffHz)} Hz`}
        dryText={`${Math.round(dry.spectralRolloffHz)} Hz`}
        deltaText={Math.abs(rolloffDelta) >= 1 ? fmtSigned(rolloffDelta, 0, ' Hz') : '0 Hz'}
        deltaTone={Math.abs(rolloffDelta) < 25 ? 'neutral' : 'neg'}
        title="Frequency below which 85% of total spectral energy resides."
      />
      <MetricCard
        label="Wiener Flatness"
        value={wet.spectralFlatness.toFixed(3)}
        dryText={dry.spectralFlatness.toFixed(3)}
        deltaText={fmtSigned(flatDelta, 3)}
        deltaTone={flatDelta < -0.005 ? 'pos' : flatDelta > 0.005 ? 'neg' : 'neutral'}
        title="Geometric / arithmetic mean of power spectrum (0 = pure tone, 1 = white noise)."
      />
      <MetricCard
        label="Fundamental (f0)"
        value={pitchText}
        dryText={dry.fundamentalHz > 0 ? `${dry.fundamentalHz.toFixed(0)} Hz` : '—'}
        deltaText={pitchNote}
        deltaTone={wet.fundamentalConfidence > 0.6 ? 'pos' : 'neutral'}
        title="Dual estimator combining normalized autocorrelation and Harmonic Product Spectrum (4 harmonics)."
      />
      <MetricCard
        label="RMS / Crest Factor"
        value={`${wet.rmsDb.toFixed(1)} dB`}
        dryText={`${dry.crestFactorDb.toFixed(1)} dB CF`}
        deltaText={`${fmtSigned(rmsDelta, 1)} dB / ${fmtSigned(crestDelta, 1)} CF`}
        deltaTone={Math.abs(rmsDelta) < 0.3 ? 'neutral' : 'neg'}
        title="Root-mean-square loudness (dBFS) and Peak-to-RMS dynamic crest factor."
      />
      <MetricCard
        label="Est. SNR Proxy"
        value={`${wet.estimatedSnrDb.toFixed(1)} dB`}
        dryText={`${dry.estimatedSnrDb.toFixed(1)} dB`}
        deltaText={fmtSigned(snrDelta, 1, ' dB')}
        deltaTone={snrDelta > 0.5 ? 'pos' : snrDelta < -0.5 ? 'neg' : 'neutral'}
        title="Dynamic contrast between 90th- and 15th-percentile STFT frame RMS levels."
      />
      <MetricCard
        label="Dominant Peak"
        value={`${Math.round(wet.dominantPeakHz)} Hz`}
        dryText={`${Math.round(dry.dominantPeakHz)} Hz`}
        deltaText={hzToNoteLabel(wet.dominantPeakHz)}
        title="Sub-bin parabolically interpolated peak in the average log-magnitude spectrum."
      />
      <MetricCard
        label="Transients / ZCR"
        value={`${wet.transientDensity.toFixed(1)} /s`}
        dryText={`${dry.transientCount} hits`}
        deltaText={`${Math.round(wet.zeroCrossingsPerSec)} ZCR/s`}
        title="Positive spectral-flux onset density per second and time-domain zero-crossing rate."
      />
    </section>
  );
};
