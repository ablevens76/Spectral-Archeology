
import React, { useState } from 'react';
import { LayerConfig, LayerType, QuantizationConfig } from '../types';
import { Knob } from './Knob';
import { QuantizationDesigner } from './QuantizationDesigner';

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
                    className="w-8 h-6 text-[9px] font-bold rounded-sm border border-gray-700 bg-[#222] text-cyan-600 hover:text-cyan-400 hover:border-cyan-900 mr-2"
                    title="Randomize Parameters"
                >
                    RND
                </button>

                <button 
                    onClick={() => handleChange('mute', !config.mute)}
                    className={`w-8 h-6 text-[9px] font-bold rounded-sm border flex items-center justify-center transition-all ${config.mute ? 'bg-red-900/50 border-red-500 text-red-500 shadow-[0_0_10px_rgba(239,68,68,0.3)]' : 'bg-[#222] border-gray-700 text-gray-500 hover:text-gray-300'}`}
                >
                    M
                </button>
                <button 
                    onClick={() => handleChange('solo', !config.solo)}
                    className={`w-8 h-6 text-[9px] font-bold rounded-sm border flex items-center justify-center transition-all ${config.solo ? 'bg-yellow-600/50 border-yellow-500 text-yellow-500 shadow-[0_0_10px_rgba(234,179,8,0.3)]' : 'bg-[#222] border-gray-700 text-gray-500 hover:text-gray-300'}`}
                >
                    S
                </button>
            </div>
        </div>

        {/* Visualization / Editor Area */}
        <div className="min-h-[100px]">
            {config.id === LayerType.TEXTURE && (
                <div className="mb-4">
                    <button 
                        onClick={() => setShowDesigner(!showDesigner)}
                        className="w-full py-1 bg-yellow-900/20 text-yellow-600 border border-yellow-700/30 text-[10px] font-mono uppercase hover:bg-yellow-900/40 transition-colors"
                    >
                        {showDesigner ? 'CLOSE EDITOR' : 'OPEN Q-TABLE DESIGNER'}
                    </button>
                    {showDesigner && config.quantization && (
                        <div className="mt-2">
                            <QuantizationDesigner config={config.quantization} onChange={handleQuantizationChange} color={config.color} />
                        </div>
                    )}
                </div>
            )}
            
            {(!showDesigner || config.id !== LayerType.TEXTURE) && (
                <div className="flex flex-col gap-6">
                    {/* Section 1: Spectral Filter */}
                    <div>
                        <div className="text-[9px] font-mono text-gray-600 mb-2 border-b border-gray-800 pb-1">SPECTRAL FILTER</div>
                        <div className="grid grid-cols-4 gap-2">
                            <Knob value={config.param1} onChange={(v) => handleChange('param1', v)} label={config.param1Label} color={config.color} size={48} />
                            <Knob value={config.param2} onChange={(v) => handleChange('param2', v)} label={config.param2Label} color={config.color} size={48} />
                            <Knob value={config.param3} onChange={(v) => handleChange('param3', v)} label={config.param3Label} color={config.color} size={48} />
                            <Knob value={config.param4} onChange={(v) => handleChange('param4', v)} label={config.param4Label} color={config.color} size={48} />
                        </div>
                    </div>

                    {/* Section 2: Codec Artifacts */}
                    <div>
                        <div className="text-[9px] font-mono text-yellow-600 mb-2 border-b border-yellow-900/30 pb-1 flex justify-between items-center">
                            <span>CODEC ARTIFACTS</span>
                            <span className="text-[8px] bg-yellow-900 text-yellow-200 px-1 rounded">NOVEL</span>
                        </div>
                        <div className="grid grid-cols-4 gap-2 pt-2">
                            <Knob isNovel={true} value={config.param5} onChange={(v) => handleChange('param5', v)} label={config.param5Label} color="#facc15" size={48} />
                            <Knob isNovel={true} value={config.param6} onChange={(v) => handleChange('param6', v)} label={config.param6Label} color="#facc15" size={48} />
                            <Knob isNovel={true} value={config.param7} onChange={(v) => handleChange('param7', v)} label={config.param7Label} color="#facc15" size={48} />
                            <Knob isNovel={true} value={config.param8} onChange={(v) => handleChange('param8', v)} label={config.param8Label} color="#facc15" size={48} />
                        </div>
                    </div>

                    {/* Section 3: Transmission Errors (NEW) */}
                    <div>
                        <div className="text-[9px] font-mono text-red-500 mb-2 border-b border-red-900/30 pb-1 flex justify-between items-center">
                            <span>TRANSMISSION ERRORS</span>
                            <span className="text-[8px] bg-red-900 text-red-200 px-1 rounded">STREAM</span>
                        </div>
                        <div className="grid grid-cols-4 gap-2 pt-2">
                            <Knob isNovel={true} value={config.param9} onChange={(v) => handleChange('param9', v)} label={config.param9Label} color="#ef4444" size={48} />
                            <Knob isNovel={true} value={config.param10} onChange={(v) => handleChange('param10', v)} label={config.param10Label} color="#ef4444" size={48} />
                            <Knob isNovel={true} value={config.param11} onChange={(v) => handleChange('param11', v)} label={config.param11Label} color="#ef4444" size={48} />
                            <Knob isNovel={true} value={config.param12} onChange={(v) => handleChange('param12', v)} label={config.param12Label} color="#ef4444" size={48} />
                        </div>
                    </div>
                </div>
            )}
        </div>

        {/* Fader Section */}
        <div className="mt-auto bg-[#111] p-2 rounded border border-white/5">
             <div className="flex justify-between items-center mb-1">
                <span className="text-[9px] text-gray-500 font-mono">OUTPUT GAIN</span>
                <span className="text-[9px] font-mono" style={{ color: config.color }}>{(config.gain * 100).toFixed(0)}%</span>
             </div>
             <input 
              type="range" 
              min="0" max="2" step="0.01"
              value={config.gain}
              onChange={(e) => handleChange('gain', parseFloat(e.target.value))}
              className="w-full h-1 bg-gray-800 appearance-none cursor-pointer accent-white rounded-none"
             />
        </div>
      </div>
    </div>
  );
};
