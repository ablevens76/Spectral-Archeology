
import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../services/audioEngine';
import { LoopRegion } from '../types';

interface ScrubberProps {
  duration: number;
  isPlaying: boolean;
  loopRegion: LoopRegion;
  onSeek: (time: number) => void;
  onLoopSet: (start: number, end: number) => void;
  onLoopClear: () => void;
  trackId: string | null;
}

export const Scrubber: React.FC<ScrubberProps> = ({ 
  duration, 
  isPlaying, 
  loopRegion, 
  onSeek, 
  onLoopSet,
  onLoopClear,
  trackId 
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const rAF = useRef<number>();
  const isDragging = useRef(false);
  const dragStart = useRef<number | null>(null);

  // Generate waveform when track changes
  useEffect(() => {
    if (!trackId) {
        setPeaks(null);
        return;
    }
    // Get 500 peaks for visualization
    const data = audioEngine.getWaveformData(500);
    setPeaks(data);
  }, [trackId]);

  // Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      const currentTime = audioEngine.getCurrentTime();
      
      // Clear
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, width, height);

      // Draw Grid
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for(let i=0; i<width; i+=width/10) {
          ctx.moveTo(i, 0);
          ctx.lineTo(i, height);
      }
      ctx.stroke();

      // Draw Waveform
      const barWidth = width / peaks.length;
      ctx.fillStyle = '#333';
      
      for (let i = 0; i < peaks.length; i++) {
        const val = peaks[i];
        const barH = val * height;
        // Center the wave
        ctx.fillRect(i * barWidth, (height - barH) / 2, barWidth, barH);
      }

      // Draw Loop Region
      if (loopRegion.active) {
          const startX = (loopRegion.start / duration) * width;
          const endX = (loopRegion.end / duration) * width;
          const loopW = endX - startX;
          
          ctx.fillStyle = 'rgba(234, 179, 8, 0.2)'; // Yellow tint
          ctx.fillRect(startX, 0, loopW, height);
          
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = 2;
          ctx.strokeRect(startX, 0, loopW, height);
      }

      // Draw Playhead
      const playX = (currentTime / duration) * width;
      ctx.strokeStyle = '#06b6d4'; // Cyan
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playX, 0);
      ctx.lineTo(playX, height);
      ctx.stroke();

      // Draw Drag Selection if active
      if (isDragging.current && dragStart.current !== null) {
          // This part handled via standard React state usually, 
          // but we can infer current mouse pos if we tracked it, 
          // simpler to just rely on committed loop region for now.
      }

      if (isPlaying) {
          rAF.current = requestAnimationFrame(draw);
      }
    };

    draw(); // Draw once immediately
    if (isPlaying) {
        rAF.current = requestAnimationFrame(draw);
    } else {
        // Stop animation if paused, but ensure one last draw for playhead update
        if(rAF.current) cancelAnimationFrame(rAF.current);
    }

    return () => {
        if (rAF.current) cancelAnimationFrame(rAF.current);
    };
  }, [peaks, duration, isPlaying, loopRegion]);

  const getTimestampFromEvent = (e: React.MouseEvent) => {
      if (!containerRef.current) return 0;
      const rect = containerRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
      return (x / rect.width) * duration;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
      isDragging.current = true;
      dragStart.current = getTimestampFromEvent(e);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
      if (!isDragging.current || dragStart.current === null) return;
      // Optional: could update a "preview" loop state here
  };

  const handleMouseUp = (e: React.MouseEvent) => {
      if (!isDragging.current || dragStart.current === null) return;
      
      const dragEnd = getTimestampFromEvent(e);
      const start = Math.min(dragStart.current, dragEnd);
      const end = Math.max(dragStart.current, dragEnd);

      if (end - start < 0.1) {
          // It was a click (seek)
          onSeek(start);
          // If shift click, maybe clear loop?
      } else {
          // It was a drag (loop)
          onLoopSet(start, end);
      }

      isDragging.current = false;
      dragStart.current = null;
  };

  const formatTime = (s: number) => {
      const mins = Math.floor(s / 60);
      const secs = Math.floor(s % 60);
      const ms = Math.floor((s % 1) * 100);
      return `${mins}:${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
  };

  return (
    <div className="w-full bg-[#080808] border-t border-gray-800 p-4 flex flex-col gap-2">
        <div className="flex justify-between items-end">
            <div className="flex gap-4 text-[10px] font-mono text-gray-500">
                <div className="flex flex-col">
                    <span>POSITION</span>
                    <span className="text-cyan-500 text-lg">
                        {formatTime(audioEngine.getCurrentTime())}
                    </span>
                </div>
                <div className="flex flex-col">
                    <span>LENGTH</span>
                    <span className="text-gray-300 text-lg">{formatTime(duration)}</span>
                </div>
                {loopRegion.active && (
                    <div className="flex flex-col ml-4 border-l border-gray-800 pl-4">
                        <span className="text-yellow-600">LOOP ACTIVE</span>
                        <span className="text-yellow-500">
                            {formatTime(loopRegion.start)} - {formatTime(loopRegion.end)}
                        </span>
                    </div>
                )}
            </div>
            
            {loopRegion.active && (
                <button 
                    onClick={onLoopClear}
                    className="px-2 py-1 text-[10px] font-mono border border-red-900 text-red-500 hover:bg-red-900/20"
                >
                    CLEAR LOOP
                </button>
            )}
        </div>

        <div 
            ref={containerRef}
            className="h-16 w-full bg-[#111] border border-gray-800 rounded overflow-hidden cursor-crosshair relative group"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => isDragging.current = false}
        >
            <canvas 
                ref={canvasRef}
                width={1000}
                height={64}
                className="w-full h-full"
            />
            {/* Hover Line */}
            <div className="absolute top-0 bottom-0 w-px bg-white/20 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
        
        <div className="text-[9px] text-gray-600 font-mono text-center">
            CLICK TO SEEK // DRAG TO LOOP // SHIFT-CLICK TO RESET
        </div>
    </div>
  );
};
