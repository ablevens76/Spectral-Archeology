import React from 'react';

interface HelpModalProps {
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => (
  <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Lab Guide">
    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h2>Spectral Archeology v2.0 — Lab Guide</h2>
        <button type="button" className="btn btn-sm" onClick={onClose}>
          Close (Esc)
        </button>
      </div>
      <p>
        100% client-side, offline Web Audio spectral forensics, restoration, and resynthesis engine.
        Every transform runs deterministically in pure TypeScript with zero cloud APIs or external requests.
      </p>

      <h3>What&apos;s Real Under the Hood</h3>
      <ul>
        <li>
          <strong>Radix-2 Cooley–Tukey FFT &amp; WOLA STFT:</strong> Float64 precision internally with
          DFT-even periodic Hann, Hamming, and Blackman windows satisfying Constant Overlap-Add (COLA)
          with <code>&lt; 1e-10</code> round-trip reconstruction error.
        </li>
        <li>
          <strong>Spectral Gate (Noise-Floor Excavation):</strong> Estimates per-bin noise using either
          the 20th-percentile magnitude across the file or your custom dragged spectrogram region, then
          applies smoothstep soft-knee attenuation with temporal exponential smoothing to curb musical noise.
        </li>
        <li>
          <strong>Residual (&ldquo;Ghost Print&rdquo;) Bus:</strong> Live playback simultaneously runs
          Dry, Wet, and exact <code>Dry − Wet</code> Residual streams so you can solo the exact hum,
          crackle, or hiss removed without phase drift.
        </li>
        <li>
          <strong>Zero-Phase Hum Notch &amp; Harmonic Comb:</strong> Forward–backward (<code>filtfilt</code>)
          RBJ biquad notch cascade removes 50/60 Hz mains hum and harmonics regardless of FFT bin spacing.
        </li>
        <li>
          <strong>Scientific Features:</strong> Spectral Centroid, 85% Rolloff, Wiener Entropy
          (Spectral Flatness), normalized Shannon Entropy, parabolically interpolated peak, dual pitch
          estimation (Normalized Autocorrelation + 4-harmonic HPS), RMS/Crest Factor, and spectral-flux
          transient onset density.
        </li>
      </ul>

      <h3>Keyboard Shortcuts</h3>
      <ul>
        <li>
          <code>Space</code> Play / Pause · <code>1</code> Dry · <code>2</code> Wet ·{' '}
          <code>3</code> Residual (Removed Artifacts)
        </li>
        <li>
          <code>R</code> Reset DSP Rack · <code>?</code> Toggle Lab Guide · <code>Esc</code> Close Drawer / Modal
        </li>
        <li>
          Knobs: Drag vertically (<code>Shift</code> for fine control), Arrow keys, <code>Home</code>/<code>End</code>, or double-click to reset.
        </li>
      </ul>

      <h3>Hidden High-Leverage Uses</h3>
      <ul>
        <li><strong>Forensic Hum Diagnostics:</strong> Drag across quiet tape lead-in to check for 50 Hz (EU/UK) vs 60 Hz (US) power-grid signatures.</li>
        <li><strong>Acoustic Instrument &amp; Synth Profiling:</strong> Export standalone vector SVG spectrograms + JSON metrics directly for papers or sample-pack docs.</li>
        <li><strong>Reproducible Sound Design:</strong> Deterministic Mulberry32 seeds make every frozen drone, crackle burst, and cassette warp 100% repeatable.</li>
      </ul>
    </div>
  </div>
);
