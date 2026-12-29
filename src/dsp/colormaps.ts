/**
 * Perceptually uniform scientific & studio colormaps for STFT spectrograms.
 * Builds fast 256-entry RGB lookup tables for zero-allocation Canvas rendering.
 */

export type ColormapName = 'obsidian-amber' | 'viridis' | 'magma' | 'cyanotype';

export interface ColormapStop {
  t: number;
  rgb: [number, number, number];
}

export const COLORMAP_STOPS: Record<ColormapName, ColormapStop[]> = {
  'obsidian-amber': [
    { t: 0.0, rgb: [8, 9, 14] },
    { t: 0.22, rgb: [24, 18, 28] },
    { t: 0.45, rgb: [110, 40, 14] },
    { t: 0.68, rgb: [204, 108, 12] },
    { t: 0.86, rgb: [245, 180, 42] },
    { t: 1.0, rgb: [255, 245, 206] },
  ],
  viridis: [
    { t: 0.0, rgb: [68, 1, 84] },
    { t: 0.2, rgb: [59, 82, 139] },
    { t: 0.45, rgb: [33, 145, 140] },
    { t: 0.72, rgb: [94, 201, 98] },
    { t: 1.0, rgb: [253, 231, 37] },
  ],
  magma: [
    { t: 0.0, rgb: [4, 3, 14] },
    { t: 0.22, rgb: [59, 15, 112] },
    { t: 0.48, rgb: [140, 41, 129] },
    { t: 0.72, rgb: [222, 73, 104] },
    { t: 0.88, rgb: [254, 159, 109] },
    { t: 1.0, rgb: [252, 253, 191] },
  ],
  cyanotype: [
    { t: 0.0, rgb: [6, 10, 16] },
    { t: 0.28, rgb: [14, 42, 66] },
    { t: 0.56, rgb: [12, 124, 158] },
    { t: 0.82, rgb: [46, 212, 230] },
    { t: 1.0, rgb: [228, 252, 255] },
  ],
};

export const COLORMAP_LABELS: Record<ColormapName, string> = {
  'obsidian-amber': 'Obsidian Amber',
  viridis: 'Viridis',
  magma: 'Magma',
  cyanotype: 'Cyanotype',
};

const lutCache = new Map<ColormapName, Uint8ClampedArray>();

export function getColormapLut(name: ColormapName): Uint8ClampedArray {
  const existing = lutCache.get(name);
  if (existing) return existing;

  const stops = COLORMAP_STOPS[name];
  const lut = new Uint8ClampedArray(256 * 3);

  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (t >= stops[j].t && t <= stops[j + 1].t) {
        s0 = stops[j];
        s1 = stops[j + 1];
        break;
      }
    }
    const span = s1.t - s0.t;
    const f = span > 0 ? (t - s0.t) / span : 0;
    lut[i * 3] = Math.round(s0.rgb[0] + (s1.rgb[0] - s0.rgb[0]) * f);
    lut[i * 3 + 1] = Math.round(s0.rgb[1] + (s1.rgb[1] - s0.rgb[1]) * f);
    lut[i * 3 + 2] = Math.round(s0.rgb[2] + (s1.rgb[2] - s0.rgb[2]) * f);
  }

  lutCache.set(name, lut);
  return lut;
}

export function sampleColormapCss(name: ColormapName, t: number): string {
  const lut = getColormapLut(name);
  const idx = Math.max(0, Math.min(255, Math.round(t * 255))) * 3;
  return `rgb(${lut[idx]},${lut[idx + 1]},${lut[idx + 2]})`;
}
