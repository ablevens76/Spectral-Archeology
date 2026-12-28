/**
 * Built-in deterministic synthetic "Excavation Specimens" so users can test
 * STFT forensics, spectral gating, hum removal, pitch tracking, and resynthesis
 * in < 1 second with zero external audio files required.
 */

import { mulberry32 } from './processors.ts';

export interface SpecimenMeta {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  excavationHint: string;
  sampleRate: number;
  durationSec: number;
}

export interface GeneratedSpecimen {
  meta: SpecimenMeta;
  channels: Float32Array[];
  sampleRate: number;
}

export const SPECIMEN_CATALOG: SpecimenMeta[] = [
  {
    id: 'vinyl-formant',
    name: 'Degraded Vinyl Formant',
    shortLabel: 'Vinyl Speech',
    description:
      'Synthetic /a/-/e/-/i/-/o/ vowel formants buried beneath 60 Hz mains hum, tape hiss, and deterministic vinyl pops.',
    excavationHint: 'Try "60 Hz Forensic Excavate" and toggle RESIDUAL to hear only the stripped hum & crackle!',
    sampleRate: 22050,
    durationSec: 3.4,
  },
  {
    id: 'harmonic-bell',
    name: 'Inharmonic Bronze Bell',
    shortLabel: 'Bronze Bell',
    description:
      'Additive strike bell with classic metallic partials (1.0, 2.0, 2.756, 4.07, 5.404) and gentle decaying noise floor.',
    excavationHint: 'Switch to Log scale + Magma colormap to trace each decaying overtone streak.',
    sampleRate: 22050,
    durationSec: 3.2,
  },
  {
    id: 'swept-chirp',
    name: 'Logarithmic Swept Chirp',
    shortLabel: 'Swept Chirp',
    description:
      'Precision 70 Hz -> 7.5 kHz log-frequency sine sweep with a faint 2nd-harmonic ghost reflection.',
    excavationHint: 'Watch Spectral Centroid & Rolloff track the curve, then engage 1978 Cassette Warp.',
    sampleRate: 22050,
    durationSec: 3.0,
  },
  {
    id: 'am-mystery',
    name: 'AM Mystery Transmission',
    shortLabel: 'AM Beacon',
    description:
      '2.1 kHz amplitude-modulated carrier with pulsing Morse-like envelope and a hidden 5.6 kHz FSK beacon in band noise.',
    excavationHint: 'Raise dynamic range to 85 dB and hunt above 5 kHz — then apply Gentle Tape De-Hiss.',
    sampleRate: 22050,
    durationSec: 3.6,
  },
  {
    id: 'tape-chord',
    name: 'Tape-Loop Chord Drift',
    shortLabel: 'Tape Chord',
    description:
      'Warm detuned electric-piano triad progression (Am9 -> Fmaj7 -> Dm9) with subtle analog floor.',
    excavationHint: 'Engage "Frozen Cathedral Drone" and drag the cyan Freeze Anchor onto your favorite chord.',
    sampleRate: 22050,
    durationSec: 4.0,
  },
];

/** Two-pole resonant biquad bandpass filter for realistic vowel formant shaping. */
function applyFormantBiquad(
  input: Float64Array,
  sampleRate: number,
  freqFn: (t: number) => number,
  bandwidthHz: number,
): Float64Array {
  const out = new Float64Array(input.length);
  let y1 = 0;
  let y2 = 0;
  let x1 = 0;
  let x2 = 0;
  for (let n = 0; n < input.length; n++) {
    const f = Math.max(80, Math.min(sampleRate * 0.45, freqFn(n / sampleRate)));
    const r = Math.exp((-Math.PI * bandwidthHz) / sampleRate);
    const omega = (2 * Math.PI * f) / sampleRate;
    const b0 = 1 - r;
    const a1 = -2 * r * Math.cos(omega);
    const a2 = r * r;
    const x0 = input[n];
    const y0 = b0 * (x0 - x2) - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[n] = y0;
  }
  return out;
}

function normalizePeak(buf: Float64Array, target = 0.88): Float32Array {
  let maxAbs = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 1e-8 ? target / maxAbs : 1;
  const out = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) out[i] = buf[i] * scale;
  return out;
}

export function generateSpecimen(id: string): GeneratedSpecimen {
  const meta = SPECIMEN_CATALOG.find((s) => s.id === id) ?? SPECIMEN_CATALOG[0];
  const sr = meta.sampleRate;
  const len = Math.floor(sr * meta.durationSec);
  const raw = new Float64Array(len);
  const rng = mulberry32(4242);

  if (meta.id === 'vinyl-formant') {
    // Glottal pulse train excitation with subtle vibrato, preceded by 0.4s noise-only lead-in
    const excitation = new Float64Array(len);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const speechEnv =
        t < 0.4 || t > 3.05
          ? 0
          : Math.min(1, (t - 0.4) / 0.08) *
            Math.min(1, (3.05 - t) / 0.1) *
            (0.65 + 0.35 * Math.max(0, Math.sin(2 * Math.PI * 1.9 * (t - 0.4))));
      const f0 = 132 + 10 * Math.sin(2 * Math.PI * 4.8 * t) + 18 * Math.sin(2 * Math.PI * 0.65 * t);
      phase += f0 / sr;
      if (phase >= 1) phase -= 1;
      // Rich harmonic glottal sawtooth derivative approximation
      const glottal = (phase < 0.45 ? Math.sin((Math.PI * phase) / 0.45) : 0) - 0.25;
      excitation[i] = glottal * speechEnv;
    }

    // Smoothly transition vowel formants /a/ -> /e/ -> /i/ -> /o/
    const f1Targets = [730, 530, 270, 500];
    const f2Targets = [1090, 1840, 2290, 870];
    const f3Targets = [2440, 2480, 3010, 2250];
    const interp = (arr: number[], t: number) => {
      const u = Math.max(0, Math.min(1, (t - 0.4) / 2.6)) * (arr.length - 1);
      const i0 = Math.floor(u);
      const i1 = Math.min(arr.length - 1, i0 + 1);
      const frac = u - i0;
      return arr[i0] * (1 - frac) + arr[i1] * frac;
    };

    const form1 = applyFormantBiquad(excitation, sr, (t) => interp(f1Targets, t), 75);
    const form2 = applyFormantBiquad(excitation, sr, (t) => interp(f2Targets, t), 95);
    const form3 = applyFormantBiquad(excitation, sr, (t) => interp(f3Targets, t), 130);

    let crackle = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const speech = form1[i] * 0.95 + form2[i] * 0.6 + form3[i] * 0.35;
      // Prominent 60 Hz mains hum + 120 Hz & 180 Hz harmonics
      const hum =
        0.14 * Math.sin(2 * Math.PI * 60 * t) +
        0.07 * Math.sin(2 * Math.PI * 120 * t + 0.4) +
        0.035 * Math.sin(2 * Math.PI * 180 * t + 1.1);
      const hiss = (rng() * 2 - 1) * 0.045;
      if (rng() < 0.0009) crackle = (rng() > 0.5 ? 1 : -1) * (0.28 + rng() * 0.3);
      raw[i] = speech + hum + hiss + crackle;
      crackle *= 0.8;
    }
  } else if (meta.id === 'harmonic-bell') {
    const partials: Array<[number, number, number]> = [
      [1.0, 1.0, 1.1],
      [2.0, 0.55, 1.4],
      [2.756, 0.42, 1.9],
      [4.07, 0.28, 2.5],
      [5.404, 0.18, 3.2],
      [6.82, 0.09, 4.1],
    ];
    const baseFreq = 261.63; // C4
    const strikeTimes = [0.15, 1.65];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let val = (rng() * 2 - 1) * 0.006;
      for (const sTime of strikeTimes) {
        if (t >= sTime) {
          const dt = t - sTime;
          const attack = Math.min(1, dt / 0.004);
          for (const [ratio, amp, decay] of partials) {
            val += attack * amp * Math.exp(-decay * dt) * Math.sin(2 * Math.PI * baseFreq * ratio * dt);
          }
          // Metallic clapper transient noise burst
          val += 0.18 * Math.exp(-90 * dt) * (rng() * 2 - 1);
        }
      }
      raw[i] = val * 0.5;
    }
  } else if (meta.id === 'swept-chirp') {
    const fStart = 70;
    const fEnd = 7500;
    const k = Math.log(fEnd / fStart) / meta.durationSec;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.05) * Math.min(1, (meta.durationSec - t) / 0.08);
      const phase = ((2 * Math.PI * fStart) / k) * (Math.exp(k * t) - 1);
      const primary = 0.78 * Math.sin(phase);
      const ghost = t > 0.25 ? 0.18 * Math.sin(phase * 2.0) : 0;
      const floor = (rng() * 2 - 1) * 0.012;
      raw[i] = (primary + ghost) * env + floor;
    }
  } else if (meta.id === 'am-mystery') {
    // Pulsing Morse-like AM envelope on 2.1 kHz carrier + hidden FSK beacon at 5.6/6.0 kHz
    const pattern = [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1, 0, 0];
    const unitSec = meta.durationSec / pattern.length;
    let fskPhase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const idx = Math.min(pattern.length - 1, Math.floor(t / unitSec));
      const bit = pattern[idx];
      const mod = 0.18 + 0.82 * bit * (0.5 + 0.5 * Math.sin(2 * Math.PI * 110 * t));
      const carrier = 0.55 * mod * Math.sin(2 * Math.PI * 2100 * t);

      // Hidden FSK beacon alternating 5600 / 6050 Hz every 0.3s
      const fskFreq = Math.floor(t / 0.3) % 2 === 0 ? 5600 : 6050;
      fskPhase += (2 * Math.PI * fskFreq) / sr;
      const beacon = 0.065 * Math.sin(fskPhase);

      const noise = (rng() * 2 - 1) * 0.05;
      raw[i] = carrier + beacon + noise;
    }
  } else {
    // Tape-Loop Chord Drift (Am9 -> Fmaj7 -> Dm9)
    const chords: number[][] = [
      [220.0, 261.63, 329.63, 392.0, 493.88],
      [174.61, 220.0, 261.63, 329.63],
      [146.83, 220.0, 261.63, 329.63, 349.23],
    ];
    const segLen = meta.durationSec / chords.length;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const cIdx = Math.min(chords.length - 1, Math.floor(t / segLen));
      const localT = t - cIdx * segLen;
      const env = Math.min(1, localT / 0.06) * Math.exp(-localT * 0.85);
      let s = 0;
      const chord = chords[cIdx];
      for (let v = 0; v < chord.length; v++) {
        const f = chord[v] * (1 + (v - 2) * 0.0012);
        s += Math.sin(2 * Math.PI * f * t) + 0.32 * Math.sin(2 * Math.PI * 2 * f * t) * Math.exp(-localT * 2.2);
      }
      const hiss = (rng() * 2 - 1) * 0.015;
      raw[i] = (s / chord.length) * env * 0.72 + hiss;
    }
  }

  return {
    meta,
    channels: [normalizePeak(raw, 0.86)],
    sampleRate: sr,
  };
}
