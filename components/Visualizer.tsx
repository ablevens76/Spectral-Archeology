
import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../services/audioEngine';
import { LayerType, VisualizerMode } from '../types';

interface VisualizerProps {
    isPlaying: boolean;
    mode: VisualizerMode;
    onToggleMode: () => void;
    isBitMasking: boolean;
    onToggleBitMask: () => void;
    onPaintBitMask: (table: number[]) => void;
    currentBitMask: number[] | undefined;
}

export const Visualizer: React.FC<VisualizerProps> = ({ 
    isPlaying, 
    mode, 
    onToggleMode,
    isBitMasking,
    onToggleBitMask,
    onPaintBitMask,
    currentBitMask
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rAF = useRef<number>();
  const [isPainting, setIsPainting] = useState(false);

  // Painting Logic
  const handlePaint = (e: React.MouseEvent) => {
      if (!isBitMasking || !canvasRef.current || !currentBitMask) return;
      
      const rect = canvasRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      
      // Map X to 0-7 (8 bands)
      const bandIndex = Math.floor((x / rect.width) * 8);
      // Map Y to 0.0-1.0 (Value)
      const value = 1.0 - Math.max(0, Math.min(1, y / rect.height));
      
      if (bandIndex >= 0 && bandIndex < 8) {
          const newTable = [...currentBitMask];
          newTable[bandIndex] = value;
          onPaintBitMask(newTable);
      }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
      if(isBitMasking) {
          setIsPainting(true);
          handlePaint(e);
      }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
      if(isBitMasking && isPainting) {
          handlePaint(e);
      }
  }

  const handleMouseUp = () => setIsPainting(false);


  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      
      // Clear with fade (scope) or solid (spectrum)
      if (mode === VisualizerMode.OSCILLOSCOPE) {
          ctx.fillStyle = 'rgba(5, 10, 5, 0.2)';
          ctx.fillRect(0, 0, width, height);
      } else {
          ctx.fillStyle = '#050505';
          ctx.fillRect(0, 0, width, height);
      }

      const drawWaveform = (analyser: AnalyserNode | null, color: string, lineWidth: number, shadow: boolean = false) => {
        if (!analyser) return;
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        analyser.getByteTimeDomainData(dataArray);

        ctx.beginPath();
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = color;
        if (shadow) {
            ctx.setLineDash([2, 4]);
        } else {
            ctx.setLineDash([]);
        }

        const sliceWidth = width * 1.0 / bufferLength;
        let x = 0;

        for (let i = 0; i < bufferLength; i++) {
          const v = dataArray[i] / 128.0;
          const y = v * height / 2;

          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);

          x += sliceWidth;
        }
        ctx.stroke();
      };

      const drawSpectrum = (analyser: AnalyserNode | null, color: string, opacity: number) => {
          if (!analyser) return;
          const bufferLength = analyser.frequencyBinCount;
          const dataArray = new Uint8Array(bufferLength);
          analyser.getByteFrequencyData(dataArray);
          
          ctx.fillStyle = color;
          ctx.globalAlpha = opacity;
          
          const barWidth = (width / bufferLength) * 2.5;
          let x = 0;
          
          // Draw log-ish distribution
          for(let i = 0; i < bufferLength; i++) {
              const barHeight = (dataArray[i] / 255) * height;
              ctx.fillRect(x, height - barHeight, barWidth, barHeight);
              x += barWidth + 1;
              if (x > width) break;
          }
          ctx.globalAlpha = 1.0;
      }

      if (mode === VisualizerMode.OSCILLOSCOPE) {
          // 1. Draw Input Shadow (The "Original Form")
          const inputAnalyser = audioEngine.getInputAnalyser();
          drawWaveform(inputAnalyser, '#334155', 3, true); 

          // 2. Draw Layers
          ctx.globalCompositeOperation = 'screen';
          drawWaveform(audioEngine.getAnalyser(LayerType.AMBIENT), '#06b6d4', 2);
          drawWaveform(audioEngine.getAnalyser(LayerType.TRANSIENT), '#d946ef', 2);
          drawWaveform(audioEngine.getAnalyser(LayerType.TEXTURE), '#eab308', 2);
          ctx.globalCompositeOperation = 'source-over';
      } else {
          // SPECTRUM MODE
          const inputAnalyser = audioEngine.getInputAnalyser();
          // Draw shadow as faint background
          drawSpectrum(inputAnalyser, '#1e293b', 0.5); 
          
          ctx.globalCompositeOperation = 'screen';
          // Draw Layers Additively
          drawSpectrum(audioEngine.getAnalyser(LayerType.AMBIENT), '#06b6d4', 0.6);
          drawSpectrum(audioEngine.getAnalyser(LayerType.TRANSIENT), '#d946ef', 0.6);
          drawSpectrum(audioEngine.getAnalyser(LayerType.TEXTURE), '#eab308', 0.6);
          ctx.globalCompositeOperation = 'source-over';
      }

      // BIT MASK OVERLAY
      if (isBitMasking && currentBitMask) {
          ctx.strokeStyle = '#4ade80'; // Green Neon
          ctx.lineWidth = 2;
          ctx.shadowBlur = 10;
          ctx.shadowColor = '#4ade80';
          ctx.beginPath();
          
          const step = width / 8;
          
          for(let i=0; i<8; i++) {
              const val = currentBitMask[i]; // 0-1
              const y = height - (val * height);
              const x = i * step;
              
              // Draw as step chart
              if (i===0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
              ctx.lineTo(x + step, y);
          }
          ctx.stroke();
          
          // Draw grid lines for bands
          ctx.strokeStyle = 'rgba(74, 222, 128, 0.2)';
          ctx.lineWidth = 1;
          ctx.shadowBlur = 0;
          for(let i=1; i<8; i++) {
              ctx.beginPath();
              ctx.moveTo(i * step, 0);
              ctx.lineTo(i * step, height);
              ctx.stroke();
          }
      }

      // CRT Scanline Overlay
      ctx.fillStyle = "rgba(0,0,0,0.1)";
      for(let i=0; i<height; i+=4) {
          ctx.fillRect(0, i, width, 1);
      }

      rAF.current = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      if (rAF.current) cancelAnimationFrame(rAF.current);
    };
  }, [isPlaying, mode, isBitMasking, currentBitMask]);

  return (
    <div className="w-full h-64 bg-black rounded-xl border-4 border-gray-800 overflow-hidden relative shadow-[inset_0_0_40px_rgba(0,0,0,0.8)] group">
       
       {/* Header UI */}
       <div className="absolute top-0 left-0 right-0 h-10 border-b border-gray-800 bg-black/50 flex justify-between items-center px-4 z-20 pointer-events-none">
           <div className="text-[10px] text-emerald-900/80 font-mono tracking-[0.2em] font-bold pointer-events-auto">
              MODEL 1984-X // {mode}
           </div>
           
           <div className="flex gap-2 pointer-events-auto">
                <button 
                    onClick={onToggleBitMask}
                    className={`flex items-center gap-2 border rounded px-2 py-1 transition-all group/btn ${isBitMasking ? 'bg-emerald-900/50 border-emerald-500 text-emerald-400 animate-pulse' : 'bg-gray-900 border-gray-700 text-gray-400 hover:border-emerald-500'}`}
                >
                   <span className="text-[9px] font-mono">BIT MASK PAINTER</span>
                </button>

               <button 
                 onClick={onToggleMode}
                 className="flex items-center gap-2 bg-gray-900 border border-gray-700 rounded px-2 py-1 hover:border-emerald-500 transition-colors group/btn"
               >
                   <div className={`w-2 h-2 rounded-full ${mode === VisualizerMode.OSCILLOSCOPE ? 'bg-emerald-500' : 'bg-gray-600'}`}></div>
                   <span className="text-[9px] font-mono text-gray-400 group-hover/btn:text-white">SCOPE</span>
                   <div className="w-px h-3 bg-gray-700 mx-1"></div>
                   <div className={`w-2 h-2 rounded-full ${mode === VisualizerMode.SPECTRUM ? 'bg-emerald-500' : 'bg-gray-600'}`}></div>
                   <span className="text-[9px] font-mono text-gray-400 group-hover/btn:text-white">FFT</span>
               </button>
           </div>
       </div>

       <canvas 
        ref={canvasRef} 
        width={1024} 
        height={300} 
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className={`w-full h-full opacity-90 filter blur-[0.5px] contrast-125 mt-2 transition-cursor ${isBitMasking ? 'cursor-crosshair' : 'cursor-default'}`}
      />
      
      {/* Grid overlay */}
      <div className="absolute inset-0 pointer-events-none z-0 opacity-20 mt-10" 
           style={{ 
               backgroundImage: `
                linear-gradient(rgba(0, 255, 100, 0.1) 1px, transparent 1px), 
                linear-gradient(90deg, rgba(0, 255, 100, 0.1) 1px, transparent 1px)
               `, 
               backgroundSize: '40px 40px' 
           }}>
      </div>
      
      {/* Screen Glare */}
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-br from-white/5 to-transparent opacity-30 rounded-lg"></div>
    </div>
  );
};
