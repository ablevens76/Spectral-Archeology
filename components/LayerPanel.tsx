
import React, { useState } from 'react';
import { LayerConfig, LayerType, QuantizationConfig } from '../types';
import { Knob } from './Knob';
import { QuantizationDesigner } from './QuantizationDesigner';
import { audioEngine } from '../services/audioEngine';

interface LayerPanelProps {
  config: LayerConfig;
  onUpdate: (config: LayerConfig) => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({ config, onUpdate }) => {
  const [showDesigner, setShowDesigner] = useState(false);
  
  const handleChange = (key: keyof LayerConfig, value: number | boolean) => {
    onUpdate({ ...config, [key]: value });
  };

  const handleQuantizationChange = (qConfig: QuantizationConfig) => {
    onUpdate({ ...config, quantization: qConfig });
  };

  const handleInject = (paramIndex: number) => {
      audioEngine.triggerInjection(config.id, paramIndex);
  };

  const handleResetLayer = () => {
      onUpdate({
          ...config,
          gain: 1.0,
          // Spectral Filters (Neutral)
          param1: 0.5,
          param2: 0.5,
          param3: 0.5,
          param4: 0.5,
          // Codec & Transmission (Off)
          param5: 0.0,
          param6: 0.0,
          param7: 0.0,
          param8: 0.0,
          param9: 0.0,
          param10: 0.0,
          param11: 0.0,
          param12: 0.0,
          // Reset Quantization if exists to flat default
          quantization: config.quantization ? {
            table: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
            preset: 'FLAT'
          } : undefined
      });
  };

  const handleRandomize = () => {
      onUpdate({
          ...config,
          param1: Math.random(),
          param2: Math.random(),
          param3: Math.random(),
          param4: Math.random(),
          param5: Math.random(), // Novel DSP
          param6: Math.random(),
          param7: Math.random(),
          param8: Math.random(),
          param9: Math.random(), // Transmit Error
          param10: Math.random(),
          param11: Math.random(),
          param12: Math.random(),
      });
  };

  return (
    <div className={`flex-1 bg-[#111] border-2 relative flex flex-col gap-4 p-1 transition-all ${showDesigner ? 'border-yellow-600' : 'border-gray-800 hover:border-gray-700'}`}>
      
      {/* Rackmount Screws */}
      <div className="absolute top-2 left-2 w-2 h-2 rounded-full bg-gray-800 shadow-[inset_1px_1px_2px_rgba(0,0,0,0.8)]"></div>
      <div className="absolute top-2 right-2 w-2 h-2 rounded-full bg-gray-800 shadow-[inset_1px_1px_2px_rgba(0,0,0,0.8)]"></div>
      <div className="absolute bottom-2 left-2 w-2 h-2 rounded-full bg-gray-800 shadow-[inset_1px_1px_2px_rgba(0,0,0,0.8)]"></div>
      <div className="absolute bottom-2 right-2 w-2 h-2 rounded-full bg-gray-800 shadow-[inset_1px_1px_2px_rgba(0,0,0,0.8)]"></div>

      {/* Inner Panel */}
      <div className="bg-[#1a1a1a] h-full rounded border border-white/5 p-4 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
        
        {/* Header */}
        <div className="flex justify-between items-start border-b border-white/10 pb-3 mb-1">
            <div>
                <h2 className="text-sm font-bold tracking-widest text-gray-300 uppercase flex items-center gap-2" style={{ textShadow: `0 0 10px ${config.color}40` }}>
                    <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: config.color }}></span>
                    {config.name}
                </h2>
                <div className="text-[9px] text-gray-600 font-mono mt-0.5 uppercase">{config.description}</div>
            </div>
            <div className="flex gap-1 items-start">
                 <button 
                    onClick={handleRandomize}
                    className="w-8 h-6 text-[9px] font-bold rounded-sm border border-gray-700 bg-[#222] text-cyan-600 hover:text-cyan-400 hover:border-cyan-900"
                    title="Randomize Parameters"
                >
                    RND
                </button>

                <button 
                    onClick={handleResetLayer}
                    className="w-8 h-6 text-[9px] font-bold rounded-sm border border-red-900 bg-[#222] text-red-600 hover:text-red-400 hover:border-red-500 mr-2"
                    title="Reset Layer Defaults"
                >
                    RST
                </button>

                <button 
                    onClick={() => handleChange('mute', !config.mute)}
                    className={`w-8 h-6 text-[9px] font-bold rounded-sm border flex items-center justify-center transition-all ${config.mute ? 'bg-red-900/50 border-red-500 text-red-500 shadow-[0_0_10px_rgba(239,68,68,0.3)]' : 'bg-[#222] border-gray-700 text-gray-500 hover:text-gray-300'}`}
                >
                    M
                </button>
            </div>
        </div>

        {/* Volume & Solo */}
        <div className="flex gap-4 items-center mb-2">
             <div className="flex-1">
                 <div className="h-1 bg-gray-800 rounded-full overflow-hidden cursor-pointer relative group"
                      onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const val = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                          handleChange('gain', val * 2); // Scale to 0-2
                      }}
                 >
                     <div 
                        className="h-full transition-all duration-75" 
                        style={{ width: `${(config.gain / 2) * 100}%`, backgroundColor: config.color }}
                     ></div>
                     <div className="absolute inset-0 opacity-0 group-hover:opacity-100 bg-white/10"></div>
                 </div>
                 <div className="flex justify-between text-[8px] font-mono text-gray-500 mt-1">
                     <span>GAIN</span>
                     <span>{(config.gain * 100).toFixed(0)}%</span>
                 </div>
             </div>
        </div>

        {/* Quantization Designer (Texture Only) */}
        {config.quantization && (
            <div className="mb-2">
                <button 
                    onClick={() => setShowDesigner(!showDesigner)}
                    className={`w-full text-[9px] font-mono border rounded py-1 transition-all ${showDesigner ? 'border-yellow-600 text-yellow-500 bg-yellow-900/20' : 'border-gray-800 text-gray-500 hover:border-gray-600'}`}
                >
                    {showDesigner ? 'HIDE Q-DESIGNER' : 'OPEN Q-DESIGNER'}
                </button>
                {showDesigner && (
                    <div className="mt-2">
                        <QuantizationDesigner 
                            config={config.quantization} 
                            onChange={handleQuantizationChange}
                            color={config.color}
                        />
                    </div>
                )}
            </div>
        )}

        {/* --- CONTROL GROUPS --- */}
        
        {/* GROUP 1: SPECTRAL FILTERS (Standard) */}
        <div className="bg-black/30 border border-gray-800/50 rounded p-2">
            <div className="text-[8px] font-mono text-gray-600 mb-2 tracking-widest border-b border-gray-800/50 pb-1">SPECTRAL CORE</div>
            <div className="flex justify-between px-1">
                <Knob 
                    label={config.param1Label} value={config.param1} 
                    onChange={(v) => handleChange('param1', v)} 
                    color={config.color} size={42}
                />
                <Knob 
                    label={config.param2Label} value={config.param2} 
                    onChange={(v) => handleChange('param2', v)} 
                    color={config.color} size={42}
                />
                <Knob 
                    label={config.param3Label} value={config.param3} 
                    onChange={(v) => handleChange('param3', v)} 
                    color={config.color} size={42}
                />
                <Knob 
                    label={config.param4Label} value={config.param4} 
                    onChange={(v) => handleChange('param4', v)} 
                    color={config.color} size={42}
                />
            </div>
        </div>

        {/* GROUP 2: CODEC ARTIFACTS (Novel - Yellow Sticker) */}
        <div className="bg-yellow-900/5 border border-yellow-900/20 rounded p-2 relative overflow-hidden">
            <div className="text-[8px] font-mono text-yellow-700/70 mb-2 tracking-widest border-b border-yellow-900/20 pb-1 flex items-center gap-2">
                CODEC ARTIFACTS
                <span className="bg-yellow-600 text-black px-1 rounded-sm font-bold text-[7px]">NOVEL</span>
            </div>
            <div className="flex justify-between px-1 relative z-10">
                <Knob 
                    label={config.param5Label} value={config.param5} 
                    onChange={(v) => handleChange('param5', v)} 
                    color="#facc15" size={42} isNovel
                />
                <Knob 
                    label={config.param6Label} value={config.param6} 
                    onChange={(v) => handleChange('param6', v)} 
                    color="#facc15" size={42} isNovel
                />
                <Knob 
                    label={config.param7Label} value={config.param7} 
                    onChange={(v) => handleChange('param7', v)} 
                    color="#facc15" size={42} isNovel
                />
                <Knob 
                    label={config.param8Label} value={config.param8} 
                    onChange={(v) => handleChange('param8', v)} 
                    color="#facc15" size={42} isNovel
                />
            </div>
            {/* Background Texture */}
            <div className="absolute -right-4 -bottom-4 text-[60px] text-yellow-500/5 font-mono font-bold rotate-[-15deg] pointer-events-none select-none">
                DSP
            </div>
        </div>

        {/* GROUP 3: TRANSMISSION ERRORS (Stream - Red Sticker + Injection) */}
        <div className="bg-red-900/5 border border-red-900/20 rounded p-2 relative overflow-hidden">
            <div className="text-[8px] font-mono text-red-700/70 mb-2 tracking-widest border-b border-red-900/20 pb-1 flex items-center gap-2">
                TRANSMISSION ERRORS
                <span className="bg-red-600 text-black px-1 rounded-sm font-bold text-[7px]">STREAM</span>
            </div>
            <div className="flex justify-between px-1 relative z-10">
                {/* Wrapper for Inject Button + Knob */}
                {[9, 10, 11, 12].map((idx) => {
                    const pKey = `param${idx}` as keyof LayerConfig;
                    const lKey = `param${idx}Label` as keyof LayerConfig;
                    
                    return (
                        <div key={idx} className="flex flex-col items-center gap-1">
                            <button 
                                onClick={() => handleInject(idx)}
                                className="w-8 h-3 bg-red-900/20 border border-red-800/50 hover:bg-red-500 hover:text-black hover:border-red-500 transition-all rounded-sm text-[7px] font-mono text-red-500 leading-none mb-1"
                                title="Inject 250ms Burst"
                            >
                                INJECT
                            </button>
                            <Knob 
                                label={config[lKey] as string} 
                                value={config[pKey] as number} 
                                onChange={(v) => handleChange(pKey, v)} 
                                color="#ef4444" 
                                size={42} 
                                isNovel
                            />
                        </div>
                    );
                })}
            </div>
             {/* Background Texture */}
             <div className="absolute -left-4 -bottom-4 text-[60px] text-red-500/5 font-mono font-bold rotate-[15deg] pointer-events-none select-none">
                ERR
            </div>
        </div>

      </div>
    </div>
  );
};
