
import React, { useState } from 'react';
import { QuantizationConfig } from '../types';

interface QuantizationDesignerProps {
  config: QuantizationConfig;
  onChange: (config: QuantizationConfig) => void;
  color: string;
}

const PRESETS: Record<string, number[]> = {
  'FLAT': [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2],
  'VOCAL CLARITY': [0.8, 0.6, 0.1, 0.0, 0.1, 0.4, 0.7, 0.9], // Clean mids, crushed ends
  'BASS PUNCH': [0.0, 0.1, 0.4, 0.6, 0.7, 0.8, 0.9, 1.0], // Clean lows
  'LO-FI': [0.6, 0.7, 0.8, 0.9, 0.9, 0.8, 0.7, 0.6], // General degradation
  'BROADCAST': [0.0, 0.0, 0.0, 0.0, 0.1, 0.1, 0.2, 0.3] // High quality
};

export const QuantizationDesigner: React.FC<QuantizationDesignerProps> = ({ config, onChange, color }) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const handleBarChange = (index: number, e: React.MouseEvent) => {
    const rect = (e.target as Element).closest('.bar-container')?.getBoundingClientRect();
    if (!rect) return;
    
    // Calculate height (0 at bottom, 1 at top)
    const height = rect.height;
    const y = e.clientY - rect.top;
    const val = 1.0 - Math.max(0, Math.min(1, y / height));
    
    const newTable = [...config.table];
    newTable[index] = val;
    onChange({ ...config, table: newTable, preset: 'CUSTOM' });
  };

  const applyPreset = (name: string) => {
    onChange({
      preset: name,
      table: [...PRESETS[name]]
    });
  };

  return (
    <div className="w-full bg-black/40 rounded-lg border border-gray-800 p-3 flex flex-col gap-3">
      {/* Header */}
      <div className="flex justify-between items-center border-b border-gray-800 pb-2">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: color }}></div>
          <span className="text-[10px] font-mono text-gray-400 tracking-widest uppercase">Q-Table Designer</span>
        </div>
        <div className="text-[10px] font-mono text-gray-500">
          {config.preset}
        </div>
      </div>

      {/* Graph Editor */}
      <div className="h-32 flex items-end justify-between gap-1 relative group select-none">
         {/* Axis Labels */}
         <div className="absolute -left-6 top-0 bottom-0 flex flex-col justify-between text-[8px] font-mono text-gray-600 py-1">
            <span>COARSE</span>
            <span>FINE</span>
         </div>

         {/* Grid Lines */}
         <div className="absolute inset-0 flex flex-col justify-between pointer-events-none opacity-20">
            {[...Array(5)].map((_, i) => (
                <div key={i} className="w-full h-px bg-gray-500 dashed"></div>
            ))}
         </div>

         {config.table.map((val, i) => (
            <div 
                key={i}
                className="bar-container relative flex-1 h-full bg-gray-900/50 rounded-sm cursor-ns-resize overflow-hidden border border-gray-800/50 hover:border-gray-600 transition-colors"
                onMouseDown={(e) => handleBarChange(i, e)}
                onMouseMove={(e) => e.buttons === 1 && handleBarChange(i, e)}
                onMouseEnter={() => setHoverIndex(i)}
                onMouseLeave={() => setHoverIndex(null)}
            >
                {/* The Bar */}
                <div 
                    className="absolute bottom-0 left-0 w-full transition-all duration-75 ease-out"
                    style={{ 
                        height: `${val * 100}%`, 
                        backgroundColor: color,
                        opacity: hoverIndex === i ? 0.8 : 0.5,
                        boxShadow: `0 0 10px ${color}40`
                    }}
                ></div>
                
                {/* Value Label on Hover */}
                <div className={`absolute bottom-1 left-0 w-full text-center text-[8px] font-mono text-black font-bold transition-opacity ${hoverIndex === i ? 'opacity-100' : 'opacity-0'}`}>
                    {(val * 100).toFixed(0)}
                </div>
            </div>
         ))}
      </div>

      {/* Frequency Labels */}
      <div className="flex justify-between px-1 text-[8px] font-mono text-gray-500">
        <span>LOW</span>
        <span>MID</span>
        <span>HIGH</span>
      </div>

      {/* Presets */}
      <div className="grid grid-cols-3 gap-1 mt-1">
         {Object.keys(PRESETS).map(preset => (
             <button
                key={preset}
                onClick={() => applyPreset(preset)}
                className={`
                    px-2 py-1 text-[9px] font-mono border rounded hover:bg-gray-800 transition-all
                    ${config.preset === preset ? `border-[${color}] text-white bg-gray-800` : 'border-gray-800 text-gray-500'}
                `}
                style={{ borderColor: config.preset === preset ? color : undefined }}
             >
                {preset}
             </button>
         ))}
      </div>
    </div>
  );
};
