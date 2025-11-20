
import React, { useState, useEffect, useRef } from 'react';

interface KnobProps {
  value: number; // 0 to 1
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  label: string;
  color?: string;
  size?: number;
  isNovel?: boolean; // New prop for sticker effect
}

export const Knob: React.FC<KnobProps> = ({ 
  value, 
  onChange, 
  label, 
  color = "#06b6d4", 
  size = 64,
  min = 0,
  max = 1,
  isNovel = false
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const startY = useRef<number>(0);
  const startVal = useRef<number>(0);

  // Convert normalized value (0-1) to angle (-145 to 145 degrees)
  const normalizedValue = (value - min) / (max - min);
  const angle = normalizedValue * 290 - 145;
  
  // SVG calculation
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (normalizedValue * circumference * 0.8); // Leave gap at bottom

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    startY.current = e.clientY;
    startVal.current = value;
    document.body.style.cursor = 'ns-resize';
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const dy = startY.current - e.clientY;
      const sensitivity = 0.005;
      let newVal = startVal.current + dy * sensitivity * (max - min);
      newVal = Math.max(min, Math.min(max, newVal));
      onChange(newVal);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      document.body.style.cursor = 'default';
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, max, min, onChange]);

  // Generate Starburst Path
  const starPath = "M30,2 L34,18 L50,14 L42,28 L58,38 L42,46 L52,60 L36,62 L30,78 L24,62 L8,60 L18,46 L2,38 L18,28 L10,14 L26,18 Z";

  return (
    <div className="flex flex-col items-center gap-2 group select-none relative">
      
      <div 
        className="relative cursor-pointer transform active:scale-95 transition-transform z-10"
        style={{ width: size, height: size }}
        onMouseDown={handleMouseDown}
      >
        {/* Sticker Background (Novel Only) */}
        {isNovel && (
            <div className="absolute -top-3 -left-3 -right-3 -bottom-3 z-[-1] animate-[spin_10s_linear_infinite]">
                <svg viewBox="0 0 60 80" width="100%" height="100%" className="drop-shadow-md">
                    <path 
                        d={starPath} 
                        fill={color} 
                        stroke="#000" 
                        strokeWidth="1"
                        transform="scale(0.9) translate(3,3)"
                    />
                </svg>
            </div>
        )}

        {/* Standard Animated Ring (Non-Novel Only) */}
        {!isNovel && (
             <div className="absolute -top-1 -left-1 -right-1 -bottom-1 z-[-1] animate-[spin_8s_linear_infinite] opacity-40">
                <svg viewBox="0 0 60 60" width="100%" height="100%">
                    <circle 
                        cx="30" cy="30" r="28" 
                        fill="none" 
                        stroke={color} 
                        strokeWidth="1" 
                        strokeDasharray="2 4"
                    />
                </svg>
            </div>
        )}

        {/* Background Tick Ring */}
        <svg width={size} height={size} viewBox="0 0 60 60" className="transform rotate-90">
          <circle 
            cx="30" cy="30" r="20" 
            className="stroke-gray-800 fill-gray-900/90"
            strokeWidth="6"
          />
          <circle 
            cx="30" cy="30" r="20" 
            stroke={isNovel ? "#000000" : color}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-75 fill-none stroke-[4px] drop-shadow-[0_0_8px_rgba(0,0,0,0.5)]"
            style={{ 
                filter: isNovel ? 'none' : `drop-shadow(0 0 5px ${color})`,
                transformOrigin: 'center',
                transform: 'rotate(145deg)' // Start offset
            }}
          />
        </svg>
        
        {/* Indicator Dot - ALWAYS WHITE */}
        <div 
          className="absolute top-0 left-0 w-full h-full pointer-events-none flex items-center justify-center"
          style={{ transform: `rotate(${angle}deg)` }}
        >
          <div className="w-1 h-3 absolute -top-[2px] rounded-full shadow-md bg-white" />
        </div>
      </div>
      
      {/* Labels */}
      <div className="text-center z-20 relative">
        <div 
            className={`text-[9px] font-mono uppercase tracking-widest transition-colors font-bold ${isNovel ? 'bg-black px-1 rounded-sm' : 'text-gray-400 group-hover:text-gray-200'}`}
            style={{ color: isNovel ? color : undefined }}
        >
            {label}
        </div>
        <div className="text-xs font-bold font-mono text-gray-500 mt-0.5">
            {value.toFixed(2)}
        </div>
      </div>
    </div>
  );
};
