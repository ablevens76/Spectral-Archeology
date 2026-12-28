/**
 * RFC / Microsoft RIFF/WAVE PCM encoder & parser supporting both 16-bit and
 * 24-bit signed little-endian integer audio with optional TPDF dither.
 */

import { mulberry32 } from './processors.ts';

export type WavBitDepth = 16 | 24;

export interface WavHeaderInfo {
  riff: string;
  wave: string;
  audioFormat: number;
  numChannels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bitsPerSample: number;
  dataOffset: number;
  dataByteLength: number;
  numFrames: number;
  durationSec: number;
}

export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  bitDepth: WavBitDepth = 16,
  dither = true,
  seed = 1024,
): ArrayBuffer {
  if (channels.length === 0) {
    throw new RangeError('encodeWav requires at least one channel');
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate must be a positive integer, got ${sampleRate}`);
  }
  if (bitDepth !== 16 && bitDepth !== 24) {
    throw new RangeError(`bitDepth must be 16 or 24, got ${String(bitDepth)}`);
  }

  const numChannels = channels.length;
  const numFrames = channels[0].length;
  for (let c = 1; c < numChannels; c++) {
    if (channels[c].length !== numFrames) {
      throw new RangeError(`Channel length mismatch: ch0=${numFrames}, ch${c}=${channels[c].length}`);
    }
  }

  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataByteLength = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');

  // fmt subchunk
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // data subchunk
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  const rng = mulberry32(seed);
  let pos = 44;

  if (bitDepth === 16) {
    const scale = 32767;
    for (let i = 0; i < numFrames; i++) {
      for (let c = 0; c < numChannels; c++) {
        let s = channels[c][i];
        if (!Number.isFinite(s)) s = 0;
        const ditherAmt = dither ? (rng() - rng()) / 32768 : 0;
        const clamped = Math.max(-1, Math.min(1, s + ditherAmt));
        const intVal = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * scale);
        view.setInt16(pos, Math.max(-32768, Math.min(32767, intVal)), true);
        pos += 2;
      }
    }
  } else {
    const maxPos = 8388607; // 2^23 - 1
    const maxNeg = -8388608; // -2^23
    for (let i = 0; i < numFrames; i++) {
      for (let c = 0; c < numChannels; c++) {
        let s = channels[c][i];
        if (!Number.isFinite(s)) s = 0;
        const ditherAmt = dither ? (rng() - rng()) / 8388608 : 0;
        const clamped = Math.max(-1, Math.min(1, s + ditherAmt));
        const rawInt = clamped < 0 ? Math.round(clamped * 8388608) : Math.round(clamped * maxPos);
        const intVal = Math.max(maxNeg, Math.min(maxPos, rawInt));
        // Little-endian 24-bit signed two's complement packing
        view.setUint8(pos, intVal & 0xff);
        view.setUint8(pos + 1, (intVal >> 8) & 0xff);
        view.setUint8(pos + 2, (intVal >> 16) & 0xff);
        pos += 3;
      }
    }
  }

  return buffer;
}

export function parseWavHeader(buffer: ArrayBuffer): WavHeaderInfo {
  if (buffer.byteLength < 44) {
    throw new RangeError(`WAV buffer too short: ${buffer.byteLength} bytes`);
  }
  const view = new DataView(buffer);
  const riff = readAscii(view, 0, 4);
  const wave = readAscii(view, 8, 4);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error(`Invalid RIFF/WAVE signature: ${riff}/${wave}`);
  }

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let dataOffset = 0;
  let dataByteLength = 0;
  let foundFmt = false;
  let foundData = false;
  let iterations = 0;

  // Bounded chunk walk handles JUNK/LIST/bext chunks emitted by real DAWs
  while (offset + 8 <= buffer.byteLength && iterations < 128) {
    iterations++;
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && payloadStart + 16 <= buffer.byteLength) {
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = view.getUint16(payloadStart + 2, true);
      sampleRate = view.getUint32(payloadStart + 4, true);
      byteRate = view.getUint32(payloadStart + 8, true);
      blockAlign = view.getUint16(payloadStart + 12, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
      foundFmt = true;
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataByteLength = Math.min(chunkSize, Math.max(0, buffer.byteLength - payloadStart));
      foundData = true;
      break;
    }

    // RIFF chunks are padded to even byte boundaries
    const step = chunkSize + (chunkSize & 1);
    if (step < 0 || payloadStart + step <= offset) break;
    offset = payloadStart + step;
  }

  if (!foundFmt || !foundData) {
    throw new Error('WAV missing required fmt or data subchunk');
  }

  const numFrames = blockAlign > 0 ? Math.floor(dataByteLength / blockAlign) : 0;
  const durationSec = sampleRate > 0 ? numFrames / sampleRate : 0;

  return {
    riff,
    wave,
    audioFormat,
    numChannels,
    sampleRate,
    byteRate,
    blockAlign,
    bitsPerSample,
    dataOffset,
    dataByteLength,
    numFrames,
    durationSec,
  };
}

export function decodeWavPcm(buffer: ArrayBuffer): { header: WavHeaderInfo; channels: Float32Array[] } {
  const header = parseWavHeader(buffer);
  if (header.audioFormat !== 1) {
    throw new Error(`Unsupported WAV format ${header.audioFormat}; only PCM (1) supported`);
  }
  const view = new DataView(buffer);
  const channels = Array.from({ length: header.numChannels }, () => new Float32Array(header.numFrames));
  let pos = header.dataOffset;

  if (header.bitsPerSample === 16) {
    for (let i = 0; i < header.numFrames; i++) {
      for (let c = 0; c < header.numChannels; c++) {
        channels[c][i] = view.getInt16(pos, true) / 32768;
        pos += 2;
      }
    }
  } else if (header.bitsPerSample === 24) {
    for (let i = 0; i < header.numFrames; i++) {
      for (let c = 0; c < header.numChannels; c++) {
        const b0 = view.getUint8(pos);
        const b1 = view.getUint8(pos + 1);
        const b2 = view.getUint8(pos + 2);
        let val = b0 | (b1 << 8) | (b2 << 16);
        if (val & 0x800000) val -= 0x1000000;
        channels[c][i] = val / 8388608;
        pos += 3;
      }
    }
  } else {
    throw new Error(`Unsupported bit depth ${header.bitsPerSample}; expected 16 or 24`);
  }

  return { header, channels };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}
