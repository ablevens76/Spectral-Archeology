/**
 * Sample-accurate Web Audio A/B/R (Dry / Wet / Residual) playback engine.
 *
 * Plays Dry, Wet, and Residual buffers synchronously through three gain buses so
 * toggling A/B comparison or auditioning the removed artifact residual never
 * drifts or clicks. Gracefully handles AudioContext autoplay suspension and
 * natural end-of-track transitions.
 */

export type ListenMode = 'wet' | 'dry' | 'residual';

export interface PlayerLoopState {
  active: boolean;
  start: number;
  end: number;
}

export interface DecodedAudioClip {
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
}

const MAX_IMPORT_SECONDS = 90;

export class LabAudioPlayer {
  private ctx: AudioContext | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private residualGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private drySource: AudioBufferSourceNode | null = null;
  private wetSource: AudioBufferSourceNode | null = null;
  private residualSource: AudioBufferSourceNode | null = null;

  private dryBuffer: AudioBuffer | null = null;
  private wetBuffer: AudioBuffer | null = null;
  private residualBuffer: AudioBuffer | null = null;

  private isPlaying = false;
  private startCtxTime = 0;
  private pauseOffset = 0;
  private durationSec = 0;
  private listenMode: ListenMode = 'wet';
  private volume = 0.85;
  private loop: PlayerLoopState = { active: false, start: 0, end: 0 };
  private playbackGeneration = 0;
  private onEndedCallback: (() => void) | null = null;

  public setOnEnded(cb: (() => void) | null): void {
    this.onEndedCallback = cb;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API is not supported in this browser.');
      }
      this.ctx = new AudioCtx();
      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();
      this.residualGain = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.7;

      this.dryGain.connect(this.masterGain);
      this.wetGain.connect(this.masterGain);
      this.residualGain.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.masterGain.gain.value = this.volume;
      this.applyListenMode(true);
    }
    return this.ctx;
  }

  public async decodeFile(file: File): Promise<DecodedAudioClip> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (audioBuffer.duration <= 0 || audioBuffer.length === 0) {
      throw new Error('Decoded audio file is empty.');
    }
    const maxSamples = Math.min(
      audioBuffer.length,
      Math.floor(audioBuffer.sampleRate * MAX_IMPORT_SECONDS),
    );
    const numChannels = Math.min(2, audioBuffer.numberOfChannels);
    const channels: Float32Array[] = [];
    for (let c = 0; c < numChannels; c++) {
      const src = audioBuffer.getChannelData(c);
      channels.push(new Float32Array(src.subarray(0, maxSamples)));
    }
    return {
      channels,
      sampleRate: audioBuffer.sampleRate,
      durationSec: maxSamples / audioBuffer.sampleRate,
    };
  }

  private createAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
    const ctx = this.ensureContext();
    const len = channels[0]?.length ?? 1;
    const buf = ctx.createBuffer(channels.length, len, sampleRate);
    for (let c = 0; c < channels.length; c++) {
      buf.copyToChannel(new Float32Array(channels[c]), c);
    }
    return buf;
  }

  public setBuffers(
    dryChannels: Float32Array[],
    wetChannels: Float32Array[],
    residualChannels: Float32Array[],
    sampleRate: number,
    preservePlaybackPosition = false,
  ): void {
    const wasPlaying = this.isPlaying;
    const currentPos = preservePlaybackPosition ? this.getCurrentTime() : 0;

    if (wasPlaying) {
      this.stopSourcesOnly();
    }

    this.dryBuffer = this.createAudioBuffer(dryChannels, sampleRate);
    this.wetBuffer = this.createAudioBuffer(wetChannels, sampleRate);
    this.residualBuffer = this.createAudioBuffer(residualChannels, sampleRate);
    this.durationSec = this.dryBuffer.duration;

    this.pauseOffset = preservePlaybackPosition
      ? Math.max(0, Math.min(Math.max(0, this.durationSec - 0.01), currentPos))
      : 0;

    if (!preservePlaybackPosition) {
      this.loop = { active: false, start: 0, end: 0 };
    } else if (this.loop.active) {
      this.loop = {
        active: true,
        start: Math.max(0, Math.min(this.loop.start, this.durationSec)),
        end: Math.max(0, Math.min(this.loop.end, this.durationSec)),
      };
      if (this.loop.end - this.loop.start < 0.05) {
        this.loop.active = false;
      }
    }

    if (wasPlaying && preservePlaybackPosition) {
      void this.play();
    }
  }

  public setListenMode(mode: ListenMode): void {
    this.listenMode = mode;
    this.applyListenMode(false);
  }

  private applyListenMode(immediate: boolean): void {
    if (!this.ctx || !this.dryGain || !this.wetGain || !this.residualGain) return;
    const t = this.ctx.currentTime;
    const dryTarget = this.listenMode === 'dry' ? 1 : 0;
    const wetTarget = this.listenMode === 'wet' ? 1 : 0;
    const resTarget = this.listenMode === 'residual' ? 1 : 0;

    if (immediate) {
      this.dryGain.gain.setValueAtTime(dryTarget, t);
      this.wetGain.gain.setValueAtTime(wetTarget, t);
      this.residualGain.gain.setValueAtTime(resTarget, t);
    } else {
      const tc = 0.012; // click-free 12ms crossfade
      this.dryGain.gain.setTargetAtTime(dryTarget, t, tc);
      this.wetGain.gain.setTargetAtTime(wetTarget, t, tc);
      this.residualGain.gain.setTargetAtTime(resTarget, t, tc);
    }
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1.5, vol));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  public setLoop(loop: PlayerLoopState): void {
    this.loop = { ...loop };
    const apply = (src: AudioBufferSourceNode | null) => {
      if (!src) return;
      src.loop = loop.active && loop.end > loop.start + 0.05;
      if (src.loop) {
        src.loopStart = loop.start;
        src.loopEnd = loop.end;
      }
    };
    apply(this.drySource);
    apply(this.wetSource);
    apply(this.residualSource);
  }

  public async play(): Promise<void> {
    if (!this.dryBuffer || !this.wetBuffer || !this.residualBuffer) return;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    this.stopSourcesOnly();
    const generation = ++this.playbackGeneration;

    let offset = this.pauseOffset;
    if (this.loop.active && this.loop.end > this.loop.start + 0.05) {
      if (offset < this.loop.start || offset >= this.loop.end) {
        offset = this.loop.start;
      }
    } else if (offset >= this.durationSec - 0.01) {
      offset = 0;
    }

    const startSource = (buf: AudioBuffer, target: AudioNode): AudioBufferSourceNode => {
      const node = ctx.createBufferSource();
      node.buffer = buf;
      node.loop = this.loop.active && this.loop.end > this.loop.start + 0.05;
      if (node.loop) {
        node.loopStart = this.loop.start;
        node.loopEnd = this.loop.end;
      }
      node.connect(target);
      return node;
    };

    if (!this.dryGain || !this.wetGain || !this.residualGain) return;
    this.drySource = startSource(this.dryBuffer, this.dryGain);
    this.wetSource = startSource(this.wetBuffer, this.wetGain);
    this.residualSource = startSource(this.residualBuffer, this.residualGain);

    this.drySource.onended = () => {
      if (generation !== this.playbackGeneration) return;
      if (this.isPlaying && !this.loop.active) {
        this.isPlaying = false;
        this.pauseOffset = 0;
        this.drySource = null;
        this.wetSource = null;
        this.residualSource = null;
        this.onEndedCallback?.();
      }
    };

    const startAt = ctx.currentTime + 0.01;
    this.drySource.start(startAt, offset);
    this.wetSource.start(startAt, offset);
    this.residualSource.start(startAt, offset);
    this.startCtxTime = startAt - offset;
    this.isPlaying = true;
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pauseOffset = this.getCurrentTime();
    this.stopSourcesOnly();
    this.isPlaying = false;
  }

  public stop(): void {
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.pauseOffset = this.loop.active ? this.loop.start : 0;
  }

  public seek(timeSec: number): void {
    const clamped = Math.max(0, Math.min(Math.max(0, this.durationSec - 0.005), timeSec));
    const wasPlaying = this.isPlaying;
    this.pauseOffset = clamped;
    if (wasPlaying) {
      void this.play();
    }
  }

  public getCurrentTime(): number {
    if (!this.ctx || !this.isPlaying) return this.pauseOffset;
    let t = Math.max(0, this.ctx.currentTime - this.startCtxTime);
    if (this.loop.active && this.loop.end > this.loop.start + 0.05) {
      const span = this.loop.end - this.loop.start;
      if (t >= this.loop.end) {
        t = this.loop.start + ((t - this.loop.start) % span);
      }
    } else if (t > this.durationSec) {
      t = this.durationSec;
    }
    return t;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getDuration(): number {
    return this.durationSec;
  }

  private stopSourcesOnly(): void {
    this.playbackGeneration++;
    const safeStop = (src: AudioBufferSourceNode | null) => {
      if (!src) return;
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Node may already have finished naturally
      }
      try {
        src.disconnect();
      } catch {
        // Already disconnected
      }
    };
    safeStop(this.drySource);
    safeStop(this.wetSource);
    safeStop(this.residualSource);
    this.drySource = null;
    this.wetSource = null;
    this.residualSource = null;
  }

  public dispose(): void {
    this.stopSourcesOnly();
    this.isPlaying = false;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}

export const labPlayer = new LabAudioPlayer();
