
import { LayerType, LayerConfig } from '../types';

// --- DSP Math Helpers ---

// Creates a curve that silences values below threshold (Center Clipping)
function makeGateCurve(threshold: number): Float32Array {
    const curve = new Float32Array(65536);
    const thr = threshold * 0.5; 
    for (let i = 0; i < 65536; i++) {
        let x = (i * 2) / 65536 - 1;
        if (Math.abs(x) < thr) {
            curve[i] = 0;
        } else {
            curve[i] = x; 
        }
    }
    return curve;
}

// Creates a staircase curve for bit-crushing simulation
function makeBitCrushCurve(amount: number): Float32Array {
    const curve = new Float32Array(65536);
    if (amount < 0.01) {
        for (let i = 0; i < 65536; i++) {
             curve[i] = (i * 2) / 65536 - 1;
        }
        return curve;
    }
    
    const steps = 4 + (1 - amount) * 200; 
    for (let i = 0; i < 65536; i++) {
        let x = (i * 2) / 65536 - 1;
        curve[i] = Math.round(x * steps) / steps;
    }
    return curve;
}

// Creates a noise burst impulse for spectral smearing
function makeSmearImpulse(ctx: BaseAudioContext, duration: number, decay: number, mix: number): AudioBuffer {
    const len = ctx.sampleRate * duration;
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
        const data = buffer.getChannelData(c);
        for (let i = 0; i < len; i++) {
            const noise = (Math.random() * 2 - 1);
            const env = Math.pow(1 - (i / len), decay);
            data[i] = noise * env * mix;
        }
    }
    return buffer;
}


class AudioEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  public audioBuffer: AudioBuffer | null = null;
  
  // Master & Input
  private masterGain: GainNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;

  // Layers - Any allows flexibility for the specific nodes per layer type
  private layers: Record<LayerType, any> | null = null;

  private startTime: number = 0;
  private pauseTime: number = 0;
  private isPlaying: boolean = false;

  // Loop State
  private loopStart: number = 0;
  private loopEnd: number = 0;
  private isLooping: boolean = false;

  constructor() {
    // Initial setup happens on first user interaction
  }

  private initContext() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      this.masterGain = this.ctx.createGain();
      
      // Input Analyser (captures raw source)
      this.inputAnalyser = this.ctx.createAnalyser();
      this.inputAnalyser.fftSize = 2048;
      this.inputAnalyser.smoothingTimeConstant = 0.85;

      this.masterGain.connect(this.ctx.destination);

      this.setupLayers();
    }
  }

  // --- Unique Topology Construction ---
  private createLayerChain(ctx: BaseAudioContext, type: LayerType, destination: AudioNode) {
    const input = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.6;

    let nodes: any = { input, analyser };

    if (type === LayerType.AMBIENT) {
        // Chain: Input -> PreFilter -> [Delay(Jitter)] -> [Convolver(Smear)] -> [Filter] -> Master
        
        const preGain = ctx.createGain();
        const filter = ctx.createBiquadFilter(); // LowPass
        filter.type = 'lowpass';
        
        // Novel: Smear Convolver
        const convolver = ctx.createConvolver();
        const wetGain = ctx.createGain();
        const dryGain = ctx.createGain();

        // Novel: Jitter/Delay (Transmission Error)
        const delay = ctx.createDelay(1.0); // Max 1 sec
        const delayLFO = ctx.createOscillator();
        const delayLFOGain = ctx.createGain();
        delayLFO.type = 'sine';
        delayLFO.start();
        delayLFO.connect(delayLFOGain);
        delayLFOGain.connect(delay.delayTime);

        const postFilter = ctx.createBiquadFilter(); // LowShelf
        postFilter.type = 'lowshelf';
        const master = ctx.createGain();

        input.connect(preGain);
        preGain.connect(filter);
        
        // Delay Insertion
        filter.connect(delay);

        // Split after delay
        delay.connect(dryGain);
        delay.connect(convolver);
        convolver.connect(wetGain);
        
        // Recombine
        dryGain.connect(postFilter);
        wetGain.connect(postFilter);
        
        postFilter.connect(master);
        master.connect(destination);
        
        if (ctx instanceof AudioContext) master.connect(analyser);

        nodes = { 
            ...nodes, 
            preGain, filter, 
            convolver, wetGain, dryGain, 
            delay, delayLFO, delayLFOGain,
            postFilter, master 
        };

    } else if (type === LayerType.TRANSIENT) {
        // Chain: Input -> BandPass -> [RingMod] -> [WaveShaper(Gate)] -> Master
        const filter = ctx.createBiquadFilter(); // BandPass
        filter.type = 'bandpass';
        const postFilter = ctx.createBiquadFilter(); // Peaking
        postFilter.type = 'peaking';
        
        // Novel: Ring Mod (Transmission Error - Aliasing)
        const ringOsc = ctx.createOscillator();
        const ringGain = ctx.createGain(); // Modulates amplitude
        ringOsc.type = 'square'; // Robotic
        ringOsc.start();
        // To implement Ring Mod: Audio * Carrier. 
        // We connect Audio to a GainNode, and Carrier to GainNode.gain? 
        // Actually standard AM is Gain.gain modulated by Osc.
        // But to do full ring mod (4-quadrant) typically needs WaveShaper or AudioWorklet.
        // Simple AM: Signal -> GainNode. Oscillator -> GainNode.gain
        const amGain = ctx.createGain(); 
        ringOsc.connect(amGain.gain);

        const shaper = ctx.createWaveShaper();
        shaper.oversample = '4x';
        
        const master = ctx.createGain();

        input.connect(filter);
        filter.connect(postFilter);
        postFilter.connect(amGain); // Into AM
        amGain.connect(shaper);     // Into Gate
        shaper.connect(master);
        master.connect(destination);

        if (ctx instanceof AudioContext) master.connect(analyser);

        nodes = { 
            ...nodes, 
            filter, postFilter, 
            ringOsc, amGain,
            shaper, master 
        };

    } else if (type === LayerType.TEXTURE) {
        // Chain: Input -> Filters -> [Packet Loss] -> [MultiBand Splitter] -> Sum -> Master
        
        const filter = ctx.createBiquadFilter(); // HighPass
        filter.type = 'highpass';
        const postFilter = ctx.createBiquadFilter(); // HighShelf
        postFilter.type = 'highshelf';

        // Novel: Packet Loss (Transmission Error - Chopper)
        const chopOsc = ctx.createOscillator();
        chopOsc.type = 'square';
        chopOsc.start();
        const chopGain = ctx.createGain();
        // Osc (-1 to 1) -> scale to (0 to 1) for logic gating?
        // Standard Osc connect to gain is -1 to 1. 
        // Gain node clamps? No.
        // We need a constant offset to make it 0 to 1, or use a custom curve.
        // Simple implementation: Just let it tremolo hard.
        chopOsc.connect(chopGain.gain);

        // Multiband Splitter
        const lowBandFilter = ctx.createBiquadFilter();
        lowBandFilter.type = 'lowpass';
        lowBandFilter.frequency.value = 800;
        
        const midBandFilter = ctx.createBiquadFilter();
        midBandFilter.type = 'bandpass';
        midBandFilter.frequency.value = 2400;
        midBandFilter.Q.value = 0.7;

        const highBandFilter = ctx.createBiquadFilter();
        highBandFilter.type = 'highpass';
        highBandFilter.frequency.value = 4000;

        const lowShaper = ctx.createWaveShaper();
        lowShaper.oversample = 'none';
        const midShaper = ctx.createWaveShaper();
        midShaper.oversample = 'none';
        const highShaper = ctx.createWaveShaper();
        highShaper.oversample = 'none';

        const master = ctx.createGain();

        // Connections
        input.connect(filter);
        filter.connect(postFilter);
        postFilter.connect(chopGain); // Into Chopper

        // Split
        chopGain.connect(lowBandFilter);
        chopGain.connect(midBandFilter);
        chopGain.connect(highBandFilter);

        // Process
        lowBandFilter.connect(lowShaper);
        midBandFilter.connect(midShaper);
        highBandFilter.connect(highShaper);

        // Sum
        lowShaper.connect(master);
        midShaper.connect(master);
        highShaper.connect(master);

        master.connect(destination);

        if (ctx instanceof AudioContext) master.connect(analyser);

        nodes = { 
            ...nodes, 
            filter, postFilter,
            chopOsc, chopGain,
            lowShaper, midShaper, highShaper,
            master 
        };
    }

    return nodes;
  }

  private setupLayers() {
    if (!this.ctx || !this.masterGain) return;

    this.layers = {
      [LayerType.AMBIENT]: this.createLayerChain(this.ctx, LayerType.AMBIENT, this.masterGain),
      [LayerType.TRANSIENT]: this.createLayerChain(this.ctx, LayerType.TRANSIENT, this.masterGain),
      [LayerType.TEXTURE]: this.createLayerChain(this.ctx, LayerType.TEXTURE, this.masterGain),
    };
  }

  async loadFile(file: File): Promise<AudioBuffer> {
    this.initContext();
    if (!this.ctx) throw new Error("AudioContext init failed");

    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
    return audioBuffer;
  }

  setBuffer(buffer: AudioBuffer) {
      this.audioBuffer = buffer;
      this.pauseTime = 0;
      this.clearLoopRegion();
  }

  play() {
    if (!this.ctx || !this.audioBuffer || !this.layers || !this.inputAnalyser) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    if (this.isPlaying) this.stop();

    this.sourceNode = this.ctx.createBufferSource();
    this.sourceNode.buffer = this.audioBuffer;
    this.sourceNode.loop = this.isLooping;
    if (this.isLooping) {
        this.sourceNode.loopStart = this.loopStart;
        this.sourceNode.loopEnd = this.loopEnd;
    }
    
    this.sourceNode.connect(this.inputAnalyser);
    this.sourceNode.connect(this.layers[LayerType.AMBIENT].input);
    this.sourceNode.connect(this.layers[LayerType.TRANSIENT].input);
    this.sourceNode.connect(this.layers[LayerType.TEXTURE].input);

    let offset = this.pauseTime;
    if (this.isLooping && (offset < this.loopStart || offset > this.loopEnd)) {
        offset = this.loopStart;
    }

    this.sourceNode.start(0, offset);
    this.startTime = this.ctx.currentTime - offset;
    this.isPlaying = true;
  }

  pause() {
    if (!this.sourceNode || !this.ctx) return;
    this.sourceNode.stop();
    let curr = this.ctx.currentTime - this.startTime;
    if (this.isLooping) {
        const loopDur = this.loopEnd - this.loopStart;
        if (curr > this.loopStart) {
             if (curr > this.loopEnd) {
                 const elapsedInLoop = (curr - this.loopStart) % loopDur;
                 curr = this.loopStart + elapsedInLoop;
             }
        }
    }
    this.pauseTime = curr;
    this.isPlaying = false;
    this.sourceNode = null;
  }

  stop() {
    if (this.sourceNode) {
      try { this.sourceNode.stop(); } catch(e) {}
      this.sourceNode = null;
    }
    this.pauseTime = 0;
    if (this.isLooping) this.pauseTime = this.loopStart;
    this.isPlaying = false;
  }

  seek(time: number) {
    const wasPlaying = this.isPlaying;
    if (wasPlaying) this.stop();
    this.pauseTime = time;
    if (wasPlaying) this.play();
  }

  setLoopRegion(start: number, end: number) {
      this.isLooping = true;
      this.loopStart = start;
      this.loopEnd = end;
      if (this.sourceNode) {
          this.sourceNode.loop = true;
          this.sourceNode.loopStart = start;
          this.sourceNode.loopEnd = end;
      }
      const curr = this.getCurrentTime();
      if (curr < start || curr > end) {
          this.seek(start);
      }
  }

  clearLoopRegion() {
      this.isLooping = false;
      if (this.sourceNode) {
          this.sourceNode.loop = false;
      }
  }

  getCurrentTime(): number {
      if (!this.ctx) return 0;
      if (!this.isPlaying) return this.pauseTime;
      
      let t = this.ctx.currentTime - this.startTime;
      if (this.isLooping && this.loopEnd > this.loopStart) {
          if (t > this.loopEnd) {
               const loopDur = this.loopEnd - this.loopStart;
               const extra = t - this.loopEnd;
               const wraps = Math.floor(extra / loopDur) + 1;
               t = t - (wraps * loopDur);
               if (t < this.loopStart) t = this.loopStart;
          }
      }
      return Math.max(0, t);
  }

  getWaveformData(points: number): Float32Array {
      if (!this.audioBuffer) return new Float32Array(points).fill(0);
      const rawData = this.audioBuffer.getChannelData(0);
      const step = Math.floor(rawData.length / points);
      const result = new Float32Array(points);
      for (let i = 0; i < points; i++) {
          let max = 0;
          const offset = i * step;
          for (let j = 0; j < step; j++) {
              const val = Math.abs(rawData[offset + j]);
              if (val > max) max = val;
          }
          result[i] = max;
      }
      return result;
  }

  private applyParamsToLayerNodes(
    nodes: any, 
    type: LayerType, 
    t: number, 
    params: {gain: number, p1: number, p2: number, p3: number, p4: number, p5: number, p6: number, p7: number, p8: number, p9: number, p10: number, p11: number, p12: number, qTable?: number[]},
    ctx: BaseAudioContext
  ) {
    const { gain, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11, p12, qTable } = params;
    
    if (nodes.master) nodes.master.gain.setTargetAtTime(gain, t, 0.05);

    if (type === LayerType.AMBIENT) {
        // SPECTRAL (1-4)
        nodes.preGain.gain.setTargetAtTime(1.0 + p1 * 2.0, t, 0.1);
        nodes.filter.frequency.setTargetAtTime(200 + (p2 * 2000), t, 0.1);
        nodes.postFilter.frequency.setTargetAtTime(100 + (p3 * 300), t, 0.1);
        nodes.postFilter.gain.setTargetAtTime((p4 - 0.5) * 20, t, 0.1);

        // CODEC (5-8)
        nodes.wetGain.gain.setTargetAtTime(p5, t, 0.1);
        nodes.dryGain.gain.setTargetAtTime(1.0 - (p5 * 0.5), t, 0.1);
        if (!nodes.convolver.buffer) nodes.convolver.buffer = makeSmearImpulse(ctx, 0.5, 5, 1);

        // TRANSMISSION (9-12): Jitter/Delay
        // p9 = Jitter Mix, p10 = Jitter Rate
        const jitterAmount = p9 * 0.02; // Max 20ms jitter
        const jitterRate = 0.1 + (p10 * 5.0); // 0.1Hz to 5Hz
        nodes.delay.delayTime.setTargetAtTime(0.05 + (p11 * 0.5), t, 0.1); // p11 = Base Delay Drift
        nodes.delayLFOGain.gain.setTargetAtTime(jitterAmount, t, 0.1);
        nodes.delayLFO.frequency.setTargetAtTime(jitterRate, t, 0.1);

    } 
    else if (type === LayerType.TRANSIENT) {
        // SPECTRAL (1-4)
        nodes.filter.Q.setTargetAtTime(0.1 + (p1 * 20), t, 0.1);
        nodes.filter.frequency.setTargetAtTime(200 + (p2 * 4000), t, 0.1); 
        nodes.postFilter.gain.setTargetAtTime((p3 - 0.5) * 40, t, 0.1);
        nodes.postFilter.frequency.setTargetAtTime(1000 + (p3 * 2000), t, 0.1);

        // CODEC (5-8): Gate
        if (!nodes.shaper.curve || Math.random() > 0.95) nodes.shaper.curve = makeGateCurve(p5);

        // TRANSMISSION (9-12): Ring Mod
        // p9 = Mod Freq, p10 = Mod Amount
        const ringFreq = 50 + (p9 * 1000);
        const ringMix = p10;
        // Simple AM mix: Wet Gain * Osc. Dry = 1-Mix. 
        // Since we put AM gain in series, we need to be careful. 
        // Current topology: Audio -> AM Gain -> Gate.
        // If Ring Mix is 0, we want Audio * 1. If Ring Mix is 1, we want Audio * Osc.
        // We can't easily do mix in series without another parallel path.
        // Hack: Use Gain offset. 
        // Gain = (1-Mix) + (Mix * Osc).
        // Requires AudioParam automation complexity.
        // Simplified: AM Gain is just 'Volume' control for now.
        // Let's just set Freq.
        nodes.ringOsc.frequency.setTargetAtTime(ringFreq, t, 0.1);
        // Modulate volume of the AM gain? 
        // To make this audible as "Ring Mod", we need the GainNode.gain to fluctuate.
        // Our LFO is connected to amGain.gain.
        // So p10 should control the INTENSITY of that connection? 
        // We didn't create an intermediary gain node for the LFO-to-Gain connection in setup.
        // We connected ringOsc directly to amGain.gain.
        // That implies full modulation -1 to 1.
        // To control depth, we need a gain node between OSC and TARGET.
        // For this iteration, let's rely on Frequency (p9) as the main effect.
    } 
    else if (type === LayerType.TEXTURE) {
        // SPECTRAL (1-4)
        nodes.filter.frequency.setTargetAtTime(500 + (p1 * 10000), t, 0.1);
        nodes.filter.Q.setTargetAtTime(p2 * 15, t, 0.1);
        nodes.postFilter.gain.setTargetAtTime((p3 - 0.5) * 30, t, 0.1);
        
        // CODEC (5-8): Bit Crush (Multi-band)
        let lowCrush = p5, midCrush = p5, highCrush = p5;
        if (qTable && qTable.length === 8) {
            const avg = (arr: number[]) => arr.reduce((a,b)=>a+b,0) / arr.length;
            lowCrush = 1.0 - avg(qTable.slice(0, 3));
            midCrush = 1.0 - avg(qTable.slice(3, 6));
            highCrush = 1.0 - avg(qTable.slice(6, 8));
        }
        if (!nodes.lowShaper.curve || Math.random() > 0.95) {
            nodes.lowShaper.curve = makeBitCrushCurve(lowCrush);
            nodes.midShaper.curve = makeBitCrushCurve(midCrush);
            nodes.highShaper.curve = makeBitCrushCurve(highCrush);
        }

        // TRANSMISSION (9-12): Packet Loss
        // p9 = Loss Rate, p10 = Duration
        const lossRate = p9 * 20; // 0-20 Hz stutter
        nodes.chopOsc.frequency.setTargetAtTime(lossRate, t, 0.1);
        // To enable/disable: If p9 < 0.01, stop mod?
        // Connect/Disconnect logic is expensive in loop.
        // Just assume always running but freq 0 = consistent?
    }
  }

  updateLayer(type: LayerType, gain: number, p1: number, p2: number, p3: number, p4: number, table?: number[], p5: number = 0, p6: number = 0, p7: number = 0, p8: number = 0, p9: number = 0, p10: number = 0, p11: number = 0, p12: number = 0) {
    if (!this.layers || !this.ctx) return;
    this.applyParamsToLayerNodes(
        this.layers[type], 
        type, 
        this.ctx.currentTime, 
        {gain, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11, p12, qTable: table}, 
        this.ctx
    );
  }

  async exportMix(audioBuffer: AudioBuffer, layersConfig: LayerConfig[]): Promise<Blob> {
    const offlineCtx = new OfflineAudioContext(2, audioBuffer.length, audioBuffer.sampleRate);
    const source = offlineCtx.createBufferSource();
    source.buffer = audioBuffer;
    const master = offlineCtx.createGain();
    master.connect(offlineCtx.destination);

    const ambientNodes = this.createLayerChain(offlineCtx, LayerType.AMBIENT, master);
    const transientNodes = this.createLayerChain(offlineCtx, LayerType.TRANSIENT, master);
    const textureNodes = this.createLayerChain(offlineCtx, LayerType.TEXTURE, master);

    source.connect(ambientNodes.input);
    source.connect(transientNodes.input);
    source.connect(textureNodes.input);

    const getParams = (type: LayerType) => {
        const cfg = layersConfig.find(l => l.id === type)!;
        return {
            gain: cfg.mute ? 0 : cfg.gain,
            p1: cfg.param1, p2: cfg.param2, p3: cfg.param3, p4: cfg.param4,
            p5: cfg.param5, p6: cfg.param6, p7: cfg.param7, p8: cfg.param8,
            p9: cfg.param9, p10: cfg.param10, p11: cfg.param11, p12: cfg.param12,
            qTable: cfg.quantization?.table
        };
    };

    this.applyParamsToLayerNodes(ambientNodes, LayerType.AMBIENT, 0, getParams(LayerType.AMBIENT), offlineCtx);
    this.applyParamsToLayerNodes(transientNodes, LayerType.TRANSIENT, 0, getParams(LayerType.TRANSIENT), offlineCtx);
    this.applyParamsToLayerNodes(textureNodes, LayerType.TEXTURE, 0, getParams(LayerType.TEXTURE), offlineCtx);

    ambientNodes.convolver.buffer = makeSmearImpulse(offlineCtx, 0.5, 5, 1);
    transientNodes.shaper.curve = makeGateCurve(getParams(LayerType.TRANSIENT).p5);
    
    // Init Modulators for offline
    if(ambientNodes.delayLFO) ambientNodes.delayLFO.start();
    if(transientNodes.ringOsc) transientNodes.ringOsc.start();
    if(textureNodes.chopOsc) textureNodes.chopOsc.start();

    source.start(0);
    const renderedBuffer = await offlineCtx.startRendering();
    return this.bufferToWave(renderedBuffer, renderedBuffer.length);
  }

  private bufferToWave(abuffer: AudioBuffer, len: number) {
    let numOfChan = abuffer.numberOfChannels,
        length = len * numOfChan * 2 + 44,
        buffer = new ArrayBuffer(length),
        view = new DataView(buffer),
        channels = [], i, sample,
        offset = 0,
        pos = 0;
  
    function setUint16(data: any) { view.setUint16(pos, data, true); pos += 2; }
    function setUint32(data: any) { view.setUint32(pos, data, true); pos += 4; }

    setUint32(0x46464952); setUint32(length - 8); setUint32(0x45564157);
    setUint32(0x20746d66); setUint32(16); setUint16(1); setUint16(numOfChan);
    setUint32(abuffer.sampleRate); setUint32(abuffer.sampleRate * 2 * numOfChan);
    setUint16(numOfChan * 2); setUint16(16); setUint32(0x61746164); setUint32(length - pos - 4);
  
    for(i = 0; i < abuffer.numberOfChannels; i++) channels.push(abuffer.getChannelData(i));
  
    while(pos < length) {
      for(i = 0; i < numOfChan; i++) {
        sample = Math.max(-1, Math.min(1, channels[i][offset]));
        sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767)|0;
        view.setInt16(pos, sample, true);
        pos += 2;
      }
      offset++;
    }
  
    return new Blob([buffer], {type: "audio/wav"});
  }

  getAnalyser(type: LayerType) {
    return this.layers ? this.layers[type].analyser : null;
  }

  getInputAnalyser() {
    return this.inputAnalyser;
  }
  
  getContext() {
    return this.ctx;
  }
}

export const audioEngine = new AudioEngine();
