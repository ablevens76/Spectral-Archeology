
import React, { useState, useEffect, useRef } from 'react';
import { LayerPanel } from './components/LayerPanel';
import { Visualizer } from './components/Visualizer';
import { Scrubber } from './components/Scrubber';
import { LayerConfig, LayerType, AudioState, Track, VisualizerMode, LoopRegion } from './types';
import { audioEngine } from './services/audioEngine';

const INITIAL_LAYERS: LayerConfig[] = [
  {
    id: LayerType.AMBIENT,
    name: 'AMBIENT FIELD',
    color: '#06b6d4', // Cyan
    description: 'Low-Freq Tonal & Room Tone',
    mute: false,
    solo: false,
    gain: 1.0,
    // Spectral (1-4)
    param1: 0.0, param1Label: 'DRIVE',
    param2: 0.5, param2Label: 'MASK FREQ',
    param3: 0.5, param3Label: 'WARM FREQ',
    param4: 0.8, param4Label: 'WARM GAIN',
    // Codec (5-8)
    param5: 0.0, param5Label: 'SMEAR',
    param6: 0.3, param6Label: 'DECAY',
    param7: 0.0, param7Label: 'PRE-DLY',
    param8: 0.0, param8Label: 'SPREAD',
    // Transmission (9-12)
    param9: 0.0, param9Label: 'JITTER MIX',
    param10: 0.2, param10Label: 'RATE',
    param11: 0.1, param11Label: 'DRIFT',
    param12: 0.0, param12Label: 'ROT'
  },
  {
    id: LayerType.TRANSIENT,
    name: 'TRANSIENT MAP',
    color: '#d946ef', // Fuchsia
    description: 'Edge Detection & Percussion',
    mute: false,
    solo: false,
    gain: 1.0,
    // Spectral (1-4)
    param1: 0.5, param1Label: 'SHARP (Q)',
    param2: 0.2, param2Label: 'CTR FREQ',
    param3: 0.7, param3Label: 'PRESENCE',
    param4: 0.0, param4Label: 'PRES FREQ',
    // Codec (5-8)
    param5: 0.0, param5Label: 'GATE THR',
    param6: 0.0, param6Label: 'KNEE',
    param7: 0.0, param7Label: 'HOLD',
    param8: 0.0, param8Label: 'RELEASE',
    // Transmission (9-12)
    param9: 0.5, param9Label: 'RING FREQ',
    param10: 0.0, param10Label: 'RING MIX',
    param11: 0.0, param11Label: 'DIFFUSE',
    param12: 0.0, param12Label: 'SHIFT'
  },
  {
    id: LayerType.TEXTURE,
    name: 'RESIDUAL DATA',
    color: '#eab308', // Yellow
    description: 'High-Freq Detail & Noise',
    mute: false,
    solo: false,
    gain: 1.0,
    // Spectral (1-4)
    param1: 0.2, param1Label: 'CUTOFF',
    param2: 0.0, param2Label: 'RES',
    param3: 0.5, param3Label: 'GRIT',
    param4: 0.0, param4Label: 'AIR',
    // Codec (5-8)
    param5: 0.0, param5Label: 'BIT CRUSH',
    param6: 0.0, param6Label: 'DITHER',
    param7: 0.0, param7Label: 'DECIMATE',
    param8: 0.0, param8Label: 'NOISE',
    // Transmission (9-12)
    param9: 0.0, param9Label: 'PACKET LOSS',
    param10: 0.1, param10Label: 'LOSS RATE',
    param11: 0.0, param11Label: 'ALIASING',
    param12: 0.0, param12Label: 'FOLD',
    quantization: {
        table: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
        preset: 'CUSTOM'
    }
  }
];

const NEUTRAL_LAYERS: LayerConfig[] = INITIAL_LAYERS.map(l => ({
    ...l,
    gain: 1.0,
    // Reset distortions
    param5: 0, param6: 0, param7: 0, param8: 0,
    param9: 0, param10: 0, param11: 0, param12: 0,
    // Neutral EQs
    param1: 0.5, param2: 0.5, param3: 0.5, param4: 0.5
}));

export default function App() {
  const [layers, setLayers] = useState<LayerConfig[]>(NEUTRAL_LAYERS);
  const [state, setState] = useState<AudioState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    isLoaded: false,
    currentTrackId: null,
    playlist: [],
    analysis: { spectralEntropy: 0, rhythmStability: 0, transientDensity: 0 },
    loopRegion: { start: 0, end: 0, active: false },
    visualizerMode: VisualizerMode.OSCILLOSCOPE,
    isBitMasking: false
  });

  const [isDragging, setIsDragging] = useState(false);
  const [showPlaylist, setShowPlaylist] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Animation Loop for Time Update ---
  useEffect(() => {
    let rAF: number;
    const update = () => {
      if (state.isPlaying) {
        setState(prev => ({
          ...prev,
          currentTime: audioEngine.getCurrentTime()
        }));
      }
      rAF = requestAnimationFrame(update);
    };
    rAF = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rAF);
  }, [state.isPlaying]);

  // --- Layer Handling ---
  const handleLayerUpdate = (updatedLayer: LayerConfig) => {
    const newLayers = layers.map(l => l.id === updatedLayer.id ? updatedLayer : l);
    setLayers(newLayers);

    // Send updates to Audio Engine
    audioEngine.updateLayer(
      updatedLayer.id,
      updatedLayer.mute ? 0 : updatedLayer.gain,
      updatedLayer.param1,
      updatedLayer.param2,
      updatedLayer.param3,
      updatedLayer.param4,
      updatedLayer.quantization?.table,
      updatedLayer.param5,
      updatedLayer.param6,
      updatedLayer.param7,
      updatedLayer.param8,
      updatedLayer.param9,
      updatedLayer.param10,
      updatedLayer.param11,
      updatedLayer.param12
    );
  };

  // --- Transport Controls ---
  const togglePlay = () => {
    if (state.isPlaying) {
      audioEngine.pause();
      setState(prev => ({ ...prev, isPlaying: false }));
    } else {
      audioEngine.play();
      setState(prev => ({ ...prev, isPlaying: true }));
    }
  };

  const handleStop = () => {
    audioEngine.stop();
    setState(prev => ({ ...prev, isPlaying: false, currentTime: 0 }));
  };

  const handleSeek = (time: number) => {
      audioEngine.seek(time);
      setState(prev => ({ ...prev, currentTime: time }));
  };

  const handleLoopSet = (start: number, end: number) => {
      audioEngine.setLoopRegion(start, end);
      setState(prev => ({ ...prev, loopRegion: { start, end, active: true } }));
  };

  const handleLoopClear = () => {
      audioEngine.clearLoopRegion();
      setState(prev => ({ ...prev, loopRegion: { ...prev.loopRegion, active: false } }));
  };

  const handleReset = () => {
      setLayers(NEUTRAL_LAYERS);
      NEUTRAL_LAYERS.forEach(l => handleLayerUpdate(l));
  };

  const handlePerturbation = (type: 'FIB' | 'PHI' | 'EUL') => {
      audioEngine.triggerPerturbation(type);
  };

  const handleExport = async () => {
    if (!state.currentTrackId || !audioEngine['audioBuffer']) return;
    
    const originalText = document.getElementById('export-btn-text');
    if(originalText) originalText.innerText = "RENDERING...";
    
    try {
        const blob = await audioEngine.exportMix(audioEngine['audioBuffer'], layers);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `spectral_archeology_mix_${Date.now()}.wav`;
        a.click();
        URL.revokeObjectURL(url);
    } catch(e) {
        console.error("Export failed", e);
    } finally {
        if(originalText) originalText.innerText = "EXPORT MIX TO WAV";
    }
  };

  // --- File Intake ---
  const loadTrack = async (file: File) => {
    try {
      const buffer = await audioEngine.loadFile(file);
      audioEngine.setBuffer(buffer);
      
      const newTrack: Track = {
          id: crypto.randomUUID(),
          name: file.name,
          file,
          buffer,
          duration: buffer.duration
      };

      setState(prev => ({
        ...prev,
        isLoaded: true,
        duration: buffer.duration,
        currentTime: 0,
        isPlaying: false,
        currentTrackId: newTrack.id,
        playlist: [...prev.playlist, newTrack]
      }));
      // Reset on new load
      handleReset();
    } catch (e) {
      console.error(e);
      alert("Failed to decode audio. Please use WAV/MP3/FLAC.");
    }
  };

  const switchTrack = (trackId: string) => {
      const track = state.playlist.find(t => t.id === trackId);
      if (!track) return;
      
      handleStop();
      audioEngine.setBuffer(track.buffer);
      setState(prev => ({
          ...prev,
          currentTrackId: track.id,
          duration: track.duration,
          currentTime: 0,
          isPlaying: false,
          loopRegion: { start: 0, end: 0, active: false } // Reset loop on track switch
      }));
      handleReset();
  };

  const unloadTrack = (trackId: string) => {
     const newPlaylist = state.playlist.filter(t => t.id !== trackId);
     if (state.currentTrackId === trackId) {
         handleStop();
         // If tracks remain, switch to first, else reset
         if (newPlaylist.length > 0) {
             switchTrack(newPlaylist[0].id);
             setState(prev => ({ ...prev, playlist: newPlaylist }));
         } else {
             setState(prev => ({ 
                 ...prev, 
                 isLoaded: false, 
                 currentTrackId: null, 
                 playlist: [],
                 duration: 0 
            }));
         }
     } else {
         setState(prev => ({ ...prev, playlist: newPlaylist }));
     }
  };

  // --- Drag & Drop Handlers ---
  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setIsDragging(true); };
  const onDragLeave = () => setIsDragging(false);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      loadTrack(e.dataTransfer.files[0]);
    }
  };

  // --- Bit Painting Handler ---
  const handlePaintBitMask = (table: number[]) => {
      const textureLayer = layers.find(l => l.id === LayerType.TEXTURE);
      if(textureLayer) {
          const updatedLayer = {
              ...textureLayer,
              quantization: { ...textureLayer.quantization!, table }
          };
          handleLayerUpdate(updatedLayer);
      }
  };

  // --- Rendering ---
  if (!state.isLoaded) {
    return (
      <div 
        className={`h-screen w-screen bg-[#050505] text-white flex items-center justify-center relative overflow-hidden transition-all duration-500 ${isDragging ? 'scale-[0.98] border-4 border-cyan-500' : ''}`}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-20"></div>
        
        <div className="z-10 flex flex-col items-center gap-8 max-w-xl text-center">
           <div className="space-y-2">
              <div className="text-xs font-mono text-cyan-500 tracking-[0.5em]">CLASSIFIED MATERIAL</div>
              <h1 className="text-6xl font-bold tracking-tighter font-inter bg-clip-text text-transparent bg-gradient-to-b from-white to-gray-600">
                SPECTRAL<br/>ARCHEOLOGY
              </h1>
           </div>
           
           <div className="p-12 border-2 border-dashed border-gray-700 rounded-lg bg-gray-900/50 hover:border-cyan-500/50 hover:bg-gray-800/50 transition-all group cursor-pointer"
                onClick={() => fileInputRef.current?.click()}
           >
              <div className="w-16 h-16 mx-auto mb-4 text-gray-500 group-hover:text-cyan-400 transition-colors">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
                  <path d="M12 8v8" strokeLinecap="round" />
                  <path d="M8 12h8" strokeLinecap="round" />
                </svg>
              </div>
              <p className="text-lg text-gray-300 font-mono">DROP AUDIO FILE</p>
              <p className="text-xs text-gray-600 mt-2 font-mono">WAV / MP3 / FLAC / AIFF</p>
           </div>
           <input type="file" ref={fileInputRef} className="hidden" onChange={(e) => e.target.files?.[0] && loadTrack(e.target.files[0])} accept="audio/*" />
        </div>
      </div>
    );
  }

  const currentTrack = state.playlist.find(t => t.id === state.currentTrackId);
  const textureLayer = layers.find(l => l.id === LayerType.TEXTURE);

  return (
    <div 
      className="h-screen w-screen bg-[#050505] text-gray-200 flex flex-col overflow-hidden font-inter"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
       {/* --- Top Bar: Status & Archive --- */}
       <header className="h-14 border-b border-gray-800 bg-[#080808] flex justify-between items-center px-6 shrink-0 z-50 relative shadow-lg">
          <div className="flex items-center gap-4">
            <div className="w-3 h-3 bg-emerald-500 rounded-full shadow-[0_0_10px_#10b981]"></div>
            <div className="flex flex-col">
                <span className="text-[10px] font-mono text-gray-500 tracking-widest">ACTIVE SUBJECT</span>
                <span className="text-sm font-bold font-mono text-white truncate max-w-[200px]">
                    {currentTrack?.name || "UNKNOWN"}
                </span>
            </div>
          </div>
          
          <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-8 opacity-50">
               <div className="text-[10px] font-mono">FREQ: 44.1kHz</div>
               <div className="text-[10px] font-mono">BIT: 16-INT</div>
               <div className="text-[10px] font-mono">LAYERS: 3</div>
          </div>

          <button 
            onClick={() => setShowPlaylist(!showPlaylist)}
            className={`px-4 py-2 text-xs font-mono border rounded hover:bg-gray-800 transition-all ${showPlaylist ? 'border-cyan-500 text-cyan-500 bg-gray-800' : 'border-gray-700 text-gray-400'}`}
          >
             TAPE ARCHIVE [{state.playlist.length}]
          </button>
       </header>

       {/* --- Playlist Drawer --- */}
       <div className={`absolute top-14 right-0 w-80 bg-[#0a0a0a] border-l border-gray-800 bottom-0 z-40 transform transition-transform duration-300 ${showPlaylist ? 'translate-x-0' : 'translate-x-full'} shadow-2xl`}>
          <div className="p-4">
             <div className="text-[10px] font-mono text-gray-500 mb-4 tracking-widest">AVAILABLE RECORDINGS</div>
             <div className="flex flex-col gap-2">
                {state.playlist.map(track => (
                    <div key={track.id} className={`group p-3 border rounded flex justify-between items-center cursor-pointer transition-all ${state.currentTrackId === track.id ? 'border-cyan-900 bg-cyan-900/20' : 'border-gray-800 hover:border-gray-600'}`} onClick={() => switchTrack(track.id)}>
                        <div className="truncate w-40 text-xs font-mono text-gray-300">{track.name}</div>
                        <button 
                            onClick={(e) => { e.stopPropagation(); unloadTrack(track.id); }}
                            className="opacity-0 group-hover:opacity-100 text-[10px] text-red-500 hover:text-red-400 px-2"
                        >
                            EJECT
                        </button>
                    </div>
                ))}
                <button 
                    className="mt-4 w-full py-3 border border-dashed border-gray-700 text-gray-500 text-xs font-mono hover:border-gray-500 hover:text-gray-300"
                    onClick={() => fileInputRef.current?.click()}
                >
                    + IMPORT NEW TAPE
                </button>
             </div>
          </div>
       </div>

       {/* --- Main Workstation Area --- */}
       <main className="flex-1 flex flex-col p-6 gap-4 overflow-y-auto">
          
          {/* 1. Visualizer & Scrubber Container */}
          <section className="flex flex-col gap-0 rounded-xl overflow-hidden border border-gray-800 shadow-2xl bg-[#030303]">
              <Visualizer 
                isPlaying={state.isPlaying} 
                mode={state.visualizerMode}
                onToggleMode={() => setState(prev => ({ ...prev, visualizerMode: prev.visualizerMode === VisualizerMode.OSCILLOSCOPE ? VisualizerMode.SPECTRUM : VisualizerMode.OSCILLOSCOPE }))}
                isBitMasking={state.isBitMasking}
                onToggleBitMask={() => {
                    // Force spectrum mode if engaging bitmask
                    if(!state.isBitMasking) {
                        setState(prev => ({ ...prev, isBitMasking: true, visualizerMode: VisualizerMode.SPECTRUM }));
                    } else {
                        setState(prev => ({ ...prev, isBitMasking: false }));
                    }
                }}
                onPaintBitMask={handlePaintBitMask}
                currentBitMask={textureLayer?.quantization?.table}
              />
              <Scrubber 
                duration={state.duration} 
                isPlaying={state.isPlaying}
                loopRegion={state.loopRegion}
                onSeek={handleSeek}
                onLoopSet={handleLoopSet}
                onLoopClear={handleLoopClear}
                trackId={state.currentTrackId}
              />
          </section>

          {/* 2. Transport Controls */}
          <section className="flex justify-between items-center py-2 px-4 bg-[#111] border border-gray-800 rounded-lg shrink-0">
              <div className="flex gap-4">
                 {/* Stop Switch */}
                 <div className="flex flex-col items-center gap-1">
                    <button 
                        className="w-12 h-12 rounded bg-gray-800 border-b-4 border-gray-900 active:border-b-0 active:translate-y-1 transition-all shadow-lg flex items-center justify-center group"
                        onClick={handleStop}
                    >
                        <div className="w-4 h-4 bg-gray-400 group-hover:bg-white rounded-sm"></div>
                    </button>
                    <span className="text-[9px] font-mono text-gray-500">STOP</span>
                 </div>
                 
                 {/* Play Switch */}
                 <div className="flex flex-col items-center gap-1">
                    <button 
                        className={`w-12 h-12 rounded border-b-4 active:border-b-0 active:translate-y-1 transition-all shadow-lg flex items-center justify-center group ${state.isPlaying ? 'bg-emerald-900 border-emerald-950' : 'bg-gray-800 border-gray-900'}`}
                        onClick={togglePlay}
                    >
                        {state.isPlaying ? (
                            <div className="w-1 h-4 bg-emerald-400 flex gap-1">
                                <div className="w-1 h-full bg-emerald-400"></div>
                                <div className="w-1 h-full bg-emerald-400"></div>
                            </div>
                        ) : (
                            <div className="w-0 h-0 border-l-[12px] border-l-gray-400 border-y-[8px] border-y-transparent group-hover:border-l-white ml-1"></div>
                        )}
                    </button>
                    <span className="text-[9px] font-mono text-gray-500">RUN</span>
                 </div>

                 <button 
                    onClick={handleReset}
                    className="ml-4 h-12 px-4 text-[9px] font-mono text-gray-500 border border-gray-800 hover:bg-gray-800 hover:text-white transition-colors rounded uppercase"
                 >
                    System<br/>Reset
                 </button>
              </div>

              {/* Intervention Module */}
              <div className="flex items-center gap-3 px-4 border-x border-gray-800">
                 <span className="text-[9px] font-mono text-gray-600 vertical-rl rotate-180 tracking-widest">INTERVENTION</span>
                 
                 <button 
                    onClick={() => handlePerturbation('FIB')}
                    className="w-10 h-10 border border-gray-700 bg-gray-900 text-gray-400 text-[9px] font-bold font-mono hover:border-cyan-500 hover:text-cyan-500 active:scale-95 transition-all rounded-sm flex items-center justify-center shadow-[inset_0_0_5px_rgba(0,0,0,1)]"
                 >
                    FIB
                 </button>
                 <button 
                    onClick={() => handlePerturbation('PHI')}
                    className="w-10 h-10 border border-gray-700 bg-gray-900 text-gray-400 text-[9px] font-bold font-mono hover:border-purple-500 hover:text-purple-500 active:scale-95 transition-all rounded-sm flex items-center justify-center shadow-[inset_0_0_5px_rgba(0,0,0,1)]"
                 >
                    PHI
                 </button>
                 <button 
                    onClick={() => handlePerturbation('EUL')}
                    className="w-10 h-10 border border-gray-700 bg-gray-900 text-gray-400 text-[9px] font-bold font-mono hover:border-yellow-500 hover:text-yellow-500 active:scale-95 transition-all rounded-sm flex items-center justify-center shadow-[inset_0_0_5px_rgba(0,0,0,1)]"
                 >
                    EUL
                 </button>
              </div>

              {/* Export Button */}
              <button 
                onClick={handleExport}
                className="group relative px-6 py-3 bg-gray-900 border border-gray-700 rounded overflow-hidden hover:border-cyan-500 transition-all"
              >
                 <div className="absolute inset-0 w-full h-full bg-[linear-gradient(45deg,transparent_25%,rgba(6,182,212,0.1)_50%,transparent_75%)] bg-[length:250%_250%,100%_100%] animate-[shimmer_2s_infinite] opacity-0 group-hover:opacity-100"></div>
                 <span id="export-btn-text" className="relative text-xs font-mono font-bold text-gray-300 group-hover:text-cyan-400 tracking-wider">EXPORT MIX TO WAV</span>
              </button>
          </section>

          {/* 3. Layer Deck */}
          <section className="flex-1 grid grid-cols-3 gap-4 min-h-[400px]">
             {layers.map(layer => (
               <LayerPanel 
                  key={layer.id} 
                  config={layer} 
                  onUpdate={handleLayerUpdate} 
               />
             ))}
          </section>

       </main>
    </div>
  );
}
