
export enum LayerType {
  AMBIENT = 'AMBIENT',
  TRANSIENT = 'TRANSIENT',
  TEXTURE = 'TEXTURE'
}

export enum VisualizerMode {
  OSCILLOSCOPE = 'OSCILLOSCOPE',
  SPECTRUM = 'SPECTRUM'
}

export interface LoopRegion {
  start: number; // seconds
  end: number;   // seconds
  active: boolean;
}

export interface QuantizationConfig {
  table: number[]; // Array of 8 values (0.0 to 1.0) representing step sizes for freq bands
  preset: string;
}

export interface LayerConfig {
  id: LayerType;
  name: string;
  color: string;
  description: string;
  mute: boolean;
  solo: boolean;
  gain: number; // 0.0 to 2.0
  
  // Group 1: Spectral Filters (Linear DSP)
  param1: number; // 0.0 to 1.0
  param1Label: string;
  param2: number; // 0.0 to 1.0
  param2Label: string;
  param3: number; // 0.0 to 1.0
  param3Label: string;
  param4: number; // 0.0 to 1.0
  param4Label: string;

  // Group 2: Codec Artifacts (Non-Linear DSP)
  param5: number; // 0.0 to 1.0
  param5Label: string;
  param6: number; // 0.0 to 1.0
  param6Label: string;
  param7: number; // 0.0 to 1.0
  param7Label: string;
  param8: number; // 0.0 to 1.0
  param8Label: string;

  // Group 3: Transmission Errors (Modulation DSP)
  param9: number; // 0.0 to 1.0
  param9Label: string;
  param10: number; // 0.0 to 1.0
  param10Label: string;
  param11: number; // 0.0 to 1.0
  param11Label: string;
  param12: number; // 0.0 to 1.0
  param12Label: string;

  // Texture Specific
  quantization?: QuantizationConfig;
}

export interface AudioAnalysis {
  spectralEntropy: number;
  rhythmStability: number; // 0.0 to 1.0 (Consciousness detection)
  transientDensity: number;
}

export interface Track {
  id: string;
  name: string;
  file: File;
  buffer: AudioBuffer;
  duration: number;
}

export interface AudioState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isLoaded: boolean;
  currentTrackId: string | null;
  playlist: Track[];
  analysis: AudioAnalysis;
  loopRegion: LoopRegion;
  visualizerMode: VisualizerMode;
  isBitMasking: boolean; // Novel: Painting mode for bit allocation
}
